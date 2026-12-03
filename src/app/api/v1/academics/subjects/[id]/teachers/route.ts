import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { subjectArmTeachers } from "@/lib/academics/class-subjects";
import { subjectBranchId } from "@/lib/academics/structure";
import { notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };
const gone = () => notFound("Subject");

// GET /api/v1/academics/subjects/[id]/teachers   every arm of every class that studies this subject, who is assigned to it there, and the staff who may be assigned (task 0139).
// Administrators of the subject's branch; anyone else, and a subject of another branch, the same 404. Assigning and removing go through the staff assignment routes.
export const GET = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>(
    { of: async (_input, _req, ctx) => subjectBranchId((await ctx.params).id), as: "administer", refuse: gone },
    async (_req, _auth, ctx, _input, branch) =>
      structureCall("SUBJECT_TEACHERS", async () => {
        const found = await subjectArmTeachers(branch.branchId, (await ctx.params).id);
        return found ? ok(found) : gone();
      }),
  ),
  { roles: [Role.ADMIN] },
);
