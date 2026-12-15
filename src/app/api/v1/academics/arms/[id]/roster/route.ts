import { z } from "zod";
import { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { armBranchId } from "@/lib/academics/structure";
import { armRoster } from "@/lib/academics/results";
import { READ_ROLES, notFound, structureCall } from "@/lib/academics/structure-http";
import { viewableArmIds } from "@/lib/students/visibility";

type Context = { params: Promise<{ id: string }> };
const query = z.object({ periodId: z.string().min(1, "periodId is required") });

// GET /api/v1/academics/arms/[id]/roster?periodId=   the students enrolled in this arm for the term's session. Staff of the arm's branch who may see its pupils (task 0139: an
// administrator, its class or subject teacher, a results approver of it, or anyone while the branch lets staff see every pupil; otherwise 403). An arm of another branch is the
// same 404 as an unknown id. An administrator's answer also says who is `cleared` for fees that term (task 0191); anyone else's has no such field.
export const GET = withAuth<Context>(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => armBranchId((await ctx.params).id), as: "staff-read", refuse: () => notFound("Class arm") },
      async (_req, auth, ctx, { query }, branch) =>
        structureCall("ARM_ROSTER", async () => {
          const armId = (await ctx.params).id;
          const mine = await viewableArmIds(auth.userId, branch.branchId, branch.role);
          if (mine && !mine.includes(armId)) return fail("You are not a class or subject teacher of this class.", 403, "FORBIDDEN");
          return ok({ students: await armRoster(branch.branchId, armId, query.periodId, branch.role === Role.ADMIN) });
        }),
    ),
  ),
  { roles: READ_ROLES },
);
