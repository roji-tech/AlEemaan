import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, fail, noStore } from "@/lib/api/envelope";
import { validateCSRF } from "@/lib/auth/csrf";
import { getClientIp, refundAttempt, reserveAttempt } from "@/lib/auth/rate-limit";
import { PORTAL_COOKIE_NAME, setPortalCookie, clearPortalCookie } from "@/lib/portal/auth";
import {
  FAMILY_SIGNIN_CLOSED,
  PORTAL_SIGNIN_FAILED,
  authenticatePortalViaAdmission,
  hasAnyAccess,
  portalAccessFor,
  resolvePortalSessionData,
  withStandingShown,
} from "@/lib/portal/service";
import { doorFor } from "@/lib/portal/door";
import { contactOf } from "@/lib/portal/contact";
import { classifyHost, readPortalConfig } from "@/lib/portals";
import { hostFromHeaders } from "@/lib/auth/csrf";
import { readJsonBody } from "@/lib/api/validate";

// Input is bounded and clean BEFORE anything reaches the database. Found by the bug hunt of 2026-10-19: there was no length limit (a 5 MB admission number went to
// the query) and a null byte made Postgres throw, which surfaced as a 500. Control characters, bidirectional overrides and lone surrogates are never part of an
// admission number, a phone, an email or a link token.
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
const clean = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !FORBIDDEN.test(value), "invalid characters")
    .refine((value) => (value as string & { isWellFormed?: () => boolean }).isWellFormed?.() ?? true, "invalid characters");

// The admission number and one secret (task 0113: the hand-pasted link token is gone with the old form; nothing in the app ever sent one).
const loginSchema = z.object({ admissionNo: clean(64), secret: clean(254) }); // 254: the longest email address

// Guessing limits (the portal had none). Reserve-then-refund like the staff sign-in (lib/auth/rate-limit.ts, one window of 5 minutes):
//   per client           a school gate or a mobile network shares one address, so this is generous;
//   per client + pupil   one person's typos;
//   per pupil, any client  a guess spread over many clients still has a ceiling. It can briefly lock a family out of the portal if someone is hammering their
//                        pupil; the other way in (the emailed link) is unaffected, and this is the price of a secret that can be the last 4 digits of a phone.
// A limit slows guessing, it cannot make a 4-digit secret safe: what the secret should be is the maintainer's open decision (open-items 1b).
const PORTAL_IP_LIMIT = 30;
const PORTAL_PAIR_LIMIT = 5;
const PORTAL_PUPIL_LIMIT = 10;
const RATE_LIMITED = "Too many sign-in attempts. Please try again in a few minutes.";
/// Admission numbers match case-insensitively, so the limit's key must too (and ignore surrounding spaces), or changing the case would reset it. A phone is one key however it is
/// written (task 0188), or each spelling would get a fresh set of guesses.
const keyOf = (typed: string) => {
  const contact = contactOf(typed);
  return contact && "phoneKey" in contact ? `phone:${contact.phoneKey}` : typed.trim().toLowerCase();
};

/**
 * POST /api/v1/portal/session
 * Authenticates a guardian/student via magic link token OR admission number + secret.
 */
export async function POST(req: NextRequest) {
  if (!validateCSRF(req)) {
    return noStore(fail("Cross-origin request blocked", 403, "CSRF"));
  }

  // Reserved at the very start, before any slow work, so concurrent requests cannot all pass a check before any of them records anything.
  const ipKey = `portal:ip:${getClientIp(req)}`;
  if (!(await reserveAttempt(ipKey, PORTAL_IP_LIMIT))) {
    return noStore(fail(RATE_LIMITED, 429, "RATE_LIMITED"));
  }

  const read = await readJsonBody(req);
  if (!read.ok) return noStore(read.response);
  const body = read.json;

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return noStore(fail("Please provide the admission number and the secret", 400));
  }

  // The address decides who is signing in (task 0113, task 0094 D2): student. is the pupil, parent. a guardian; the school's own address and the staff ones have no family sign-in.
  const { config } = readPortalConfig();
  const door = doorFor(classifyHost(hostFromHeaders(req.headers), config));
  if (door === "NONE") return noStore(fail(PORTAL_SIGNIN_FAILED, 401));

  const reserved = [ipKey];
  let result;
  {
    const pupil = keyOf(parsed.data.admissionNo);
    const pairKey = `${ipKey}:${pupil}`;
    if (!(await reserveAttempt(pairKey, PORTAL_PAIR_LIMIT))) {
      return noStore(fail(RATE_LIMITED, 429, "RATE_LIMITED"));
    }
    reserved.push(pairKey);
    const pupilKey = `portal:pupil:${pupil}`;
    if (!(await reserveAttempt(pupilKey, PORTAL_PUPIL_LIMIT))) {
      return noStore(fail(RATE_LIMITED, 429, "RATE_LIMITED"));
    }
    reserved.push(pupilKey);
    result = await authenticatePortalViaAdmission(parsed.data.admissionNo, parsed.data.secret, door, ipKey);
  }

  // The secret was right but the branch's sign-in is switched off: said plainly (403, like the staff sign-in's closed answer), and not counted as a failed guess.
  if (result.code === "LOGIN_CLOSED") {
    for (const key of reserved) await refundAttempt(key);
    return noStore(fail(result.error ?? FAMILY_SIGNIN_CLOSED, 403, "LOGIN_CLOSED"));
  }
  // The code was right but its term has ended (task 0186 D1): said plainly, and not counted as a failed guess either.
  if (result.code === "CODE_ENDED") {
    for (const key of reserved) await refundAttempt(key);
    return noStore(fail(result.error!, 401, "CODE_ENDED"));
  }
  if (!result.success || !result.sessionToken) {
    return noStore(fail(result.error || "Authentication failed", 401));
  }

  // A correct sign-in hands its reservations back, so it never counts against the family's own future attempts.
  for (const key of reserved) await refundAttempt(key);

  const response = ok({
    student: result.student,
    siblingStudents: result.siblingStudents,
    actor: result.actor,
    access: result.access,
  });

  return noStore(setPortalCookie(response, result.sessionToken));
}

/**
 * GET /api/v1/portal/session
 * Retrieves current verified portal session and list of authorized students.
 */
export async function GET(req: NextRequest) {
  const token = req.cookies.get(PORTAL_COOKIE_NAME)?.value;
  const data = await resolvePortalSessionData(token);

  if (!data) {
    return noStore(fail("Portal session expired or invalid", 401));
  }

  // The pupil signed in as comes first. Whether the others are shown is the setting of THAT pupil's branch for this actor, read now.
  const everyone = await portalAccessFor(data.students, data.session.actor);
  // A pupil whose standing leaves nothing to open (task 0045) is not part of the session; when that is the pupil signed in as, the session is over.
  const reachable = data.students.filter((student) => hasAnyAccess(everyone[student.id]!));
  if (!reachable.some((student) => student.id === data.session.primaryStudentId))
    return noStore(fail("Portal session expired or invalid", 401));
  const students = everyone[data.session.primaryStudentId]!.siblings
    ? reachable
    : reachable.filter((student) => student.id === data.session.primaryStudentId);

  return noStore(
    ok({
      session: data.session,
      students: students.map(withStandingShown),
      // What this sign-in may do for each pupil, by the settings of the pupil's branch RIGHT NOW (the screens only decide what to show; every route checks again).
      actor: data.session.actor,
      access: Object.fromEntries(students.map((student) => [student.id, everyone[student.id]])),
    }),
  );
}

/**
 * DELETE /api/v1/portal/session
 * Signs out of the parent/student portal by clearing the portal session cookie.
 */
export async function DELETE(req: NextRequest) {
  if (!validateCSRF(req)) {
    return noStore(fail("Cross-origin request blocked", 403, "CSRF"));
  }

  return noStore(clearPortalCookie(ok({ loggedOut: true })));
}
