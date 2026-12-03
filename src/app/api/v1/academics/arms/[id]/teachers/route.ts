import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { armSubjectTeachers } from "@/lib/academics/class-subjects";
import { armBranchId } from "@/lib/academics/structure";
import { notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };
const gone = () => notFound("Class arm");

// GET /api/v1/academics/arms/[id]/teachers   the subjects the arm's class studies, who is assigned to each for this arm, and the staff who may be assigned (task 0139). Administrators of
// the arm's branch; anyone else, and an arm of another branch, the same 404. Assigning and removing go through the staff assignment routes.
export const GET = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>(
    { of: async (_input, _req, ctx) => armBranchId((await ctx.params).id), as: "administer", refuse: gone },
    async (_req, _auth, ctx, _input, branch) =>
      structureCall("ARM_TEACHERS", async () => {
        const found = await armSubjectTeachers(branch.branchId, (await ctx.params).id);
        return found ? ok(found) : gone();
      }),
  ),
  { roles: [Role.ADMIN] },
);
