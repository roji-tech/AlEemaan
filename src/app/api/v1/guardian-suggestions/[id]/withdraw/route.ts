import { Role } from "@prisma/client";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { withAuth } from "@/lib/auth/with-auth";
import { GuardianError } from "@/lib/guardians/service";
import { withdrawSuggestion } from "@/lib/guardians/suggestions";

type Context = { params: Promise<{ id: string }> };

// POST /api/v1/guardian-suggestions/[id]/withdraw   the sender takes back a suggestion that is still waiting (task 0194). Another person's is the same 404 as an unknown one; one already
// answered is a 409. Audited.
export const POST = withAuth<Context>(
  async (_req, auth, ctx) => {
    try {
      await withdrawSuggestion(auth.userId, (await ctx.params).id);
      return noStore(ok({ withdrawn: true }));
    } catch (error) {
      if (error instanceof GuardianError) return noStore(fail(error.message, error.status, error.code));
      throw error;
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
