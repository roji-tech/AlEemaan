import { z } from "zod";
import { Role } from "@prisma/client";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { CLEARANCE_BATCH_MAX, clearanceList, setCleared } from "@/lib/finance/clearance";
import { feeItemFailure } from "@/lib/finance/fee-items-http";

// Fee clearance (task 0191). Administrators of the branch (a superadmin, or an ADMIN of that very branch; a branch that is not theirs: 403 in the body, 404 in the address, ADR 0015). Identifies only: nothing is withheld.
// GET /api/v1/finance/clearance?branchId=&periodId=&classGroupId=&classArmId=&q=   the pupils of the term's session, each cleared or not, with a hint of what their invoice says.
// PUT /api/v1/finance/clearance { branchId, periodId, studentIds: [1..200], cleared, note? }   mark or unmark; audited; a pupil of another branch is a 404 for the whole request.
const id = z.string().trim().min(1).max(64);
const query = z.object({
  branchId: id,
  periodId: id,
  classGroupId: id.optional(),
  classArmId: id.optional(),
  q: z.string().trim().max(100).optional(),
});
const body = z.strictObject({
  branchId: id,
  periodId: id,
  studentIds: z.array(id).min(1).max(CLEARANCE_BATCH_MAX),
  cleared: z.boolean(),
  note: z.string().trim().max(300).nullable().optional(),
});
const PER_WINDOW = 60; // per administrator per 5 minutes: a batch is up to 200 pupils, so 60 is plenty for a whole school

async function guarded(label: string, run: () => Promise<Response>) {
  try {
    return await run();
  } catch (error) {
    const known = feeItemFailure(error);
    if (known) return known;
    console.error(`[${label}_ERROR]`, error);
    return fail("Unable to complete the request", 500, "INTERNAL");
  }
}

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query: q }) => q.branchId, as: "administer" },
      async (_req, _auth, _ctx, { query: q }) =>
        guarded("FEE_CLEARANCE_GET", async () =>
          noStore(ok(await clearanceList(q.branchId, q.periodId, { classGroupId: q.classGroupId, classArmId: q.classArmId, q: q.q }))),
        ),
    ),
  ),
  { roles: [Role.ADMIN] },
);

export const PUT = withAuth(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, unknown>(
      { of: ({ body }) => body.branchId, as: "administer", where: "body" },
      async (_req, auth, _ctx, { body: input }) => {
        if (!(await reserveAttempt(`fee-clearance:${auth.userId}`, PER_WINDOW)))
          return noStore(fail("Too many changes in a short time. Please try again in a few minutes.", 429, "RATE_LIMITED"));
        return guarded("FEE_CLEARANCE_PUT", async () =>
          noStore(
            ok(await setCleared(auth.userId, input.branchId, input.periodId, input.studentIds, input.cleared, input.note?.trim() || null)),
          ),
        );
      },
    ),
  ),
  { roles: [Role.ADMIN] },
);
