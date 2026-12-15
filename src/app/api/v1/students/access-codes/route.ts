import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ok, fail, noStore } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { adminScope } from "@/lib/auth/branch-access";
import { CLASS_SHEET_MAX, NoCurrentTerm, classPupils, regenerateClass, signInAddresses } from "@/lib/portal/access-codes";
import { currentTerms } from "@/lib/portal/terms";
import { clearedIds } from "@/lib/finance/clearance";

// GET  /api/v1/students/access-codes?branchId=&classGroupId=&classArmId=   how many pupils a class sheet would make codes for (and replace), before anyone confirms; and how many of them
//                                       are cleared for fees this term (`cleared`, task 0191; null when the branch has no current term).
// POST /api/v1/students/access-codes { branchId, classGroupId, classArmId?, which, expect, clearedOnly? }   new pupil codes for every live pupil of that class (or arm), and a code for each pupil's
//                                       main guardian who has none (one per guardian across the sheet, task 0113 D8), returned ONCE as slips to print.
// Task 0113 (task 0094 3a: "Print access codes for this class"). An administrator of that branch or a superadmin (403 for a branch named that is not theirs). `expect` must equal the
// count the screen showed, so a class that changed in between is not replaced blind. At most CLASS_SHEET_MAX pupils (choose an arm beyond that). Audited per pupil, without codes.
const id = z.string().trim().min(1).max(64);
const query = z.object({ branchId: id, classGroupId: id, classArmId: id.optional() });
const body = z.strictObject({
  branchId: id,
  classGroupId: id,
  classArmId: id.optional(),
  which: z.enum(["pupil", "guardian", "both"]),
  expect: z.number().int().min(1).max(CLASS_SHEET_MAX),
  /// Task 0191: only the pupils cleared for fees this term (`expect` is then THEIR number). It identifies only: without it every pupil of the class gets a code, as before.
  clearedOnly: z.boolean().optional(),
});

async function classOf(branchId: string, classGroupId: string, classArmId?: string) {
  const group = await prisma.classGroup.findFirst({ where: { id: classGroupId, branchId, archivedAt: null }, select: { name: true } });
  if (!group) return null;
  if (classArmId && !(await prisma.classArm.findFirst({ where: { id: classArmId, branchId, classGroupId }, select: { id: true } })))
    return null;
  return group;
}
const TOO_MANY = `More than ${CLASS_SHEET_MAX} pupils: choose one arm at a time.`;

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "administer" },
      async (_req, _auth, _ctx, { query: q }) => {
        if (!(await classOf(q.branchId, q.classGroupId, q.classArmId))) return noStore(fail("No such class.", 404, "NOT_FOUND"));
        const pupils = await classPupils(q.branchId, q.classGroupId, q.classArmId);
        const term = (await currentTerms([q.branchId])).get(q.branchId);
        const cleared = term
          ? await clearedIds(
              q.branchId,
              term.id,
              pupils.map((p) => p.id),
            )
          : null;
        return noStore(
          ok({
            count: Math.min(pupils.length, CLASS_SHEET_MAX + 1),
            tooMany: pupils.length > CLASS_SHEET_MAX,
            max: CLASS_SHEET_MAX,
            cleared: cleared ? pupils.filter((p) => cleared.has(p.id)).length : null,
          }),
        );
      },
    ),
  ),
  { roles: [Role.ADMIN] },
);

export const POST = withAuth(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, unknown>(
      { of: ({ body }) => body.branchId, as: "administer", where: "body" },
      async (_req, auth, _ctx, { body: input }) => {
        if (!(await classOf(input.branchId, input.classGroupId, input.classArmId)))
          return noStore(fail("No such class.", 404, "NOT_FOUND"));
        const everyone = await classPupils(input.branchId, input.classGroupId, input.classArmId);
        if (everyone.length > CLASS_SHEET_MAX) return noStore(fail(TOO_MANY, 413, "TOO_MANY"));
        // The mark is read for the same term the codes are made for. With no current term nothing can be filtered on, so a request that asks for it is refused, not answered with everyone.
        const term = (await currentTerms([input.branchId])).get(input.branchId);
        const cleared = term
          ? await clearedIds(
              input.branchId,
              term.id,
              everyone.map((p) => p.id),
            )
          : null;
        if (input.clearedOnly && !cleared) return noStore(fail(new NoCurrentTerm().message, 409, "NO_CURRENT_TERM"));
        const pupils = input.clearedOnly && cleared ? everyone.filter((p) => cleared.has(p.id)) : everyone;
        if (pupils.length !== input.expect)
          return noStore(
            fail(
              `The class now has ${pupils.length} pupils, not ${input.expect}. Look again before replacing their codes.`,
              409,
              "CONFLICT",
            ),
          );
        if (!(await reserveAttempt(`access-code-sheet:${auth.userId}`, 10))) {
          return noStore(fail("Several class sheets were made in the last few minutes. Please wait a few minutes.", 429, "RATE_LIMITED"));
        }
        try {
          const slips = await regenerateClass(auth.userId, await adminScope(auth.userId), pupils, input.which);
          // `cleared` is for the person at the desk, on screen only: the slip that is printed and handed to a family never says it.
          return noStore(
            ok({
              slips: slips.map((s) => ({ ...s, ...(cleared ? { cleared: cleared.has(s.studentId) } : {}) })),
              signIn: signInAddresses(),
            }),
          );
        } catch (error) {
          if (error instanceof NoCurrentTerm) return noStore(fail(error.message, 409, "NO_CURRENT_TERM"));
          throw error;
        }
      },
    ),
  ),
  { roles: [Role.ADMIN] },
);
