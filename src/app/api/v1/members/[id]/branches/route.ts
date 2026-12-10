import { z } from "zod";
import { fail, ok } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { stepUpFailure, stepUpProofSchema, verifyStepUpProof } from "@/lib/auth/step-up";
import { branchRolesOf, setBranchRoles } from "@/lib/members/branch-roles";
import { branchIdField, isPlausibleId, memberFailure, notFound } from "@/lib/members/http";

// GET /api/v1/members/[id]/branches   every branch of the school with this person's role in it (task 0180)
// PUT /api/v1/members/[id]/branches   { roles: [{ branchId, role: "ADMIN" | "TEACHING_STAFF" | "NON_TEACHING_STAFF" | null }], stepUp? }
// Superadmins only. Sets the role in each branch named (`null`: no access there), all or nothing, at once and without an e-mail; branches not named stay as they are. Making someone an
// administrator needs `stepUp`, a fresh proof of who is asking. Nobody changes their own; a pupil's, parent's, suspended or terminated membership is refused. `[id]` is any one of the
// person's memberships.
const CHANGES_PER_WINDOW = 60;
type Ctx = { params: Promise<{ id: string }> };

export const GET = withAuth<Ctx>(
  async (_req, _auth, ctx) => {
    const { id } = await ctx.params;
    const found = isPlausibleId(id) ? await branchRolesOf(id) : null;
    return found ? ok(found) : notFound("member");
  },
  { superAdmin: true },
);

const body = z.strictObject({
  roles: z
    .array(z.strictObject({ branchId: branchIdField, role: z.enum(["ADMIN", "TEACHING_STAFF", "NON_TEACHING_STAFF"]).nullable() }))
    .min(1)
    .max(200)
    .refine((list) => new Set(list.map((r) => r.branchId)).size === list.length, "Name each branch once."),
  stepUp: stepUpProofSchema.optional(),
});

export const PUT = withAuth(
  validate({ body }, async (_req, auth: AuthContext, ctx: Ctx, { body: input }) => {
    const { id } = await ctx.params;
    if (!isPlausibleId(id)) return notFound("member");
    if (!(await reserveAttempt(`member:change:${auth.userId}`, CHANGES_PER_WINDOW)))
      return fail("Too many changes. Please try again in a few minutes.", 429, "RATE_LIMITED");
    if (input.stepUp) {
      const proof = await verifyStepUpProof(auth.userId, input.stepUp);
      if (!proof.ok) return stepUpFailure(proof);
    }
    const result = await setBranchRoles(auth.userId, id, input.roles, input.stepUp !== undefined);
    if (result.ok) return ok({ changed: result.changed, signedOut: result.signedOut });
    const where = result.branchName ? `${result.branchName}: ` : "";
    if (result.reason === "PROOF_NEEDED") {
      const message = "Confirm with your password or your authenticator code to make someone an administrator.";
      return fail(message, 400, "PROOF_NEEDED", [{ path: "body.stepUp.value", message }]);
    }
    if (result.reason === "PUPIL_OR_PARENT")
      return fail(`${where}this person signs in there as a pupil or parent, so that is not changed here.`, 409, "PUPIL_OR_PARENT");
    return memberFailure(result.reason);
  }),
  { superAdmin: true },
);
