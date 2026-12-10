import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { categoryBranchId, categoryPatch, updateCategory } from "@/lib/academics/class-categories";
import { notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };

// PATCH /api/v1/academics/class-categories/[id] { name?, arabicText?, colour?, minSubjects?, maxSubjects?, archived? }   (task 0162) Administrators of the category's branch; another branch's id is the
// same 404 as an unknown one. Archiving is refused (409) while live arms or class subjects still use the category.
export const PATCH = withAuth<Context>(
  validate(
    { body: categoryPatch },
    withBranch<Parsed<z.infer<typeof categoryPatch>, undefined>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => categoryBranchId((await ctx.params).id), as: "administer", refuse: () => notFound("Category") },
      async (_req, auth, ctx, { body }) =>
        structureCall("CLASS_CATEGORY_UPDATE", async () => {
          const updated = await updateCategory(auth.userId, (await ctx.params).id, body);
          return updated ? ok({ category: updated }) : notFound("Category");
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
