import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { setSubjectCategories, subjectCategoriesInput } from "@/lib/academics/class-categories";
import { classGroupBranchId } from "@/lib/academics/structure";
import { notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };

// PUT /api/v1/academics/class-groups/[id]/subject-categories { subjectId, categories: [{ categoryId, isOptional }] }   (task 0162) Sets which categories of arm a class subject is for; an empty
// list = every arm, as before. `ticked`: pupils kept on the subject because it became optional for their arm. Administrators of the class's branch. 409 for a category of another branch or an archived one, and while marks that are not published yet would be left outside.
export const PUT = withAuth<Context>(
  validate(
    { body: subjectCategoriesInput },
    withBranch<Parsed<z.infer<typeof subjectCategoriesInput>, undefined>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => classGroupBranchId((await ctx.params).id), as: "administer", refuse: () => notFound("Class") },
      async (_req, auth, ctx, { body }) =>
        structureCall("SUBJECT_CATEGORIES_SET", async () => {
          const saved = await setSubjectCategories(auth.userId, (await ctx.params).id, body);
          return saved ? ok({ subjectId: body.subjectId, ...saved }) : notFound("Class subject");
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
