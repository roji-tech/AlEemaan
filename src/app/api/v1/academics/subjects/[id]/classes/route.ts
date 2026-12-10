import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { addSubjectToClasses, subjectBranchId, subjectClassesInput } from "@/lib/academics/structure";
import { notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };
const gone = () => notFound("Subject");

// POST /api/v1/academics/subjects/[id]/classes { classGroupIds }   Puts this subject on those classes (task 0179); nothing is removed. Administrators of the subject's branch;
// another branch's subject is the same 404 as an unknown id. All or nothing: an archived subject, or a class that is unknown, archived or of another branch, is a 409.
export const POST = withAuth<Context>(
  validate(
    { body: subjectClassesInput },
    withBranch<Parsed<z.infer<typeof subjectClassesInput>, undefined>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => subjectBranchId((await ctx.params).id), as: "administer", refuse: gone },
      async (_req, auth, ctx, { body }) =>
        structureCall("SUBJECT_ADD_TO_CLASSES", async () => {
          const classGroupIds = await addSubjectToClasses(auth.userId, (await ctx.params).id, body.classGroupIds);
          return classGroupIds ? ok({ classGroupIds }) : gone();
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
