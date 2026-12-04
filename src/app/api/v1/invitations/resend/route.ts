import { after } from "next/server";
import type { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { mailInvitations } from "@/lib/invitations/mail";
import { RESENDS_PER_INVITATION, resendBody } from "@/lib/invitations/rules";
import { resendInvitation } from "@/lib/invitations/service";
import { isPlausibleId, scopeOrForbidden } from "@/lib/members/http";

// POST /api/v1/invitations/resend { ids }                                (task 0156: resend several at once)
// Each one is what the single Resend does: a fresh link and seven days, the earlier link dead, audited. Every id gets its own answer: `sent`, `gone` (not an open sent invitation the caller
// may see), `recent` (resent too often just now), `rate-limited` (the administrator's own limit; this one and the rest are left alone). One person ticked for several branches in the same role
// gets one e-mail. E-mails go out after the response. ADMIN only; a branch administrator reaches only their branches (and never an administrator's invitation).
const PER_ADMINISTRATOR = 200; // in five minutes: the same ceiling as inviting from a file

type Answer = { id: string; result: "sent" | "gone" | "recent" | "rate-limited" };
type Mail = { email: string; role: Role; invitations: { branchName: string; token: string }[] };

export const POST = withAuth(
  validate({ body: resendBody }, async (_req, auth: AuthContext, _ctx: unknown, { body }) => {
    const scope = await scopeOrForbidden(auth.userId);
    if (scope instanceof Response) return scope;
    const ids = [...new Set(body.ids)];
    const outcomes: Answer[] = [];
    const mails = new Map<string, Mail>();
    // Registered before the work: a resend has already killed the old link, so its e-mail must go even if a later one fails.
    after(async () => {
      for (const mail of mails.values()) {
        try {
          await mailInvitations({ ...mail, inviterName: auth.user.name });
        } catch (error) {
          console.error("[invitations] mail failed:", error instanceof Error ? error.message : error);
        }
      }
    });
    for (const [index, id] of ids.entries()) {
      if (!(await reserveAttempt(`invite:bulk-resend:${auth.userId}`, PER_ADMINISTRATOR))) {
        outcomes.push(...ids.slice(index).map((rest) => ({ id: rest, result: "rate-limited" as const })));
        break;
      }
      if (!isPlausibleId(id)) {
        outcomes.push({ id, result: "gone" });
        continue;
      }
      if (!(await reserveAttempt(`invite:resend:${id}`, RESENDS_PER_INVITATION))) {
        outcomes.push({ id, result: "recent" });
        continue;
      }
      const resent = await resendInvitation(auth.userId, id, scope);
      if (!resent) {
        outcomes.push({ id, result: "gone" });
        continue;
      }
      const { email, role, branchName } = resent.invitation;
      const key = `${role} ${email}`;
      const mail = mails.get(key) ?? { email, role, invitations: [] };
      mail.invitations.push({ branchName, token: resent.token });
      mails.set(key, mail);
      outcomes.push({ id, result: "sent" });
    }
    const sent = outcomes.filter((o) => o.result === "sent").length;
    if (outcomes.every((o) => o.result === "rate-limited")) {
      return fail("Too many invitations. Please try again in a few minutes.", 429, "RATE_LIMITED");
    }
    return ok({ outcomes, sent });
  }),
  { roles: ["ADMIN"] },
);
