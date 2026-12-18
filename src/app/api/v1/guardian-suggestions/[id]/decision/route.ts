import { Role } from "@prisma/client";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { adminScope } from "@/lib/auth/branch-access";
import { GuardianError } from "@/lib/guardians/service";
import { decisionBody, type DecisionBody } from "@/lib/guardians/suggestion-input";
import { decideSuggestion } from "@/lib/guardians/suggestions";

type Context = { params: Promise<{ id: string }> };

// POST /api/v1/guardian-suggestions/[id]/decision { decision: "approve" | "decline", reason? }   an administrator of the suggestion's branch (or a superadmin) answers it (task 0194). A decline
// needs a reason, which the teacher sees. Approving does what Add guardian does, all or nothing: the guardian (one with the same whole phone or e-mail and name is reused) is linked to every
// pupil. A suggestion of another branch is the same 404 as an unknown one; the sender cannot decide their own (403). 409: already answered, or a pupil or the guardian is no longer there.
type Body = DecisionBody;

export const POST = withAuth<Context>(
  validate<Body, undefined, AuthContext, Context>({ body: decisionBody }, async (_req, auth, ctx, { body }: Parsed<Body, undefined>) => {
    try {
      const done = await decideSuggestion(await adminScope(auth.userId), auth.userId, (await ctx.params).id, body);
      return noStore(ok(done));
    } catch (error) {
      if (error instanceof GuardianError) return noStore(fail(error.message, error.status, error.code));
      throw error;
    }
  }),
  { roles: [Role.ADMIN] },
);
