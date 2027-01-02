import { z } from "zod";
import { ok, fail, noStore } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { hasActiveMfa } from "@/lib/auth/mfa/service";
import { mfaConfigured } from "@/lib/auth/mfa/secret-box";
import { adminTwoStepRequired, adminTwoStepView, setAdminTwoStep } from "@/lib/auth/admin-two-step";
import { stepUpFailure, stepUpProofSchema, verifyStepUpProof } from "@/lib/auth/step-up";

// GET   /api/v1/settings/admin-two-step   whether administrators must use two-step verification (task 0197), and what the screen needs to say about it. A superadmin.
// PATCH /api/v1/settings/admin-two-step { required, stepUp }   switches it. A superadmin with a fresh proof; turning it ON also needs two-step verification on their own
//                                         account, so the person who turns it on can never be shut out by it. Audited.
const body = z.strictObject({ required: z.boolean(), stepUp: stepUpProofSchema });

export const GET = withAuth(async (_req, auth) => noStore(ok(await adminTwoStepView(auth.userId))), { superAdmin: true });

export const PATCH = withAuth(
  validate({ body }, async (_req, auth: AuthContext, _ctx, { body: input }: Parsed<z.infer<typeof body>, undefined>) => {
    if (input.required !== (await adminTwoStepRequired())) {
      if (input.required && !mfaConfigured()) return fail("Two-step verification is unavailable on this server.", 409, "MFA_UNAVAILABLE");
      if (input.required && !(await hasActiveMfa(auth.userId)))
        return fail("Set up two-step verification on your own account first.", 409, "ENROL_FIRST");
      const proof = await verifyStepUpProof(auth.userId, input.stepUp);
      if (!proof.ok) return stepUpFailure(proof);
      await setAdminTwoStep(auth.userId, input.required);
    }
    return noStore(ok(await adminTwoStepView(auth.userId)));
  }),
  { superAdmin: true },
);
