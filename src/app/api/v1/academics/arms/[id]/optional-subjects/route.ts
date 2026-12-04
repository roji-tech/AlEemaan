import { z } from "zod";
import { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch, type BranchGrant } from "@/lib/auth/with-branch";
import { armChoices, changeChoices, choicesInput } from "@/lib/academics/optional-subjects";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { armBranchId } from "@/lib/academics/structure";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { isClassTeacherOf } from "@/lib/academics/teaching";

type Context = { params: Promise<{ id: string }> };
const gone = () => notFound("Class arm");

/// What this person may do about the arm's choices: see them (an administrator or a class teacher of it) and change them (an administrator, or a class teacher while the branch lets).
async function rights(userId: string, branch: BranchGrant, armId: string) {
  if (branch.role === Role.ADMIN) return { see: true, choose: true };
  if (!(await isClassTeacherOf(userId, branch.branchId, armId))) return { see: false, choose: false };
  return { see: true, choose: (await staffPermissionsOf(branch.branchId)).classTeacherChooseSubjects };
}

// GET /api/v1/academics/arms/[id]/optional-subjects   the arm's optional subjects, its pupils this session and what each has chosen (task 0148). Administrators and the arm's class teachers.
// PUT /api/v1/academics/arms/[id]/optional-subjects { add: [{ studentId, subjectId }], remove: [...] }   administrators, and class teachers while the branch allows it. All or nothing;
// 409 when a pupil or subject does not belong, or an unpublished mark holds a choice being removed. An arm of another branch is the same 404 as an unknown one.
export const GET = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>(
    { of: async (_input, _req, ctx) => armBranchId((await ctx.params).id), as: "staff-write", refuse: gone },
    async (_req, auth, ctx, _input, branch) =>
      structureCall("ARM_OPTIONAL_SUBJECTS", async () => {
        const armId = (await ctx.params).id;
        const may = await rights(auth.userId, branch, armId);
        if (!may.see) return fail("Only an administrator or this class's class teacher can see these choices.", 403, "FORBIDDEN");
        const found = await armChoices(branch.branchId, armId);
        return found ? ok({ ...found, mayChoose: may.choose }) : gone();
      }),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);

export const PUT = withAuth<Context>(
  validate(
    { body: choicesInput },
    withBranch<Parsed<z.infer<typeof choicesInput>, undefined>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => armBranchId((await ctx.params).id), as: "staff-write", refuse: gone },
      async (_req, auth, ctx, { body }, branch) =>
        structureCall("ARM_OPTIONAL_SUBJECTS_SET", async () => {
          const armId = (await ctx.params).id;
          if (!(await rights(auth.userId, branch, armId)).choose)
            return fail("Only an administrator, or a class teacher when the school allows it, can choose these.", 403, "FORBIDDEN");
          const done = await changeChoices(auth.userId, branch.branchId, armId, body);
          return done ? ok(done) : gone();
        }),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
