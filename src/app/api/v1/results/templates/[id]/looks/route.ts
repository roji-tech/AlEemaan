import { Role } from "@prisma/client";
import { ok, noStore } from "@/lib/api/envelope";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { templateBranchId } from "@/lib/results/templates";
import { looksOfTemplate } from "@/lib/results/template-looks";

type Context = { params: Promise<{ id: string }> };
const gone = () => notFound("Result template");

// GET /api/v1/results/templates/[id]/looks   Administrators of the template's branch (another branch's template is a 404). The template's present look and the looks it had before, newest first,
// each with when it was replaced and by whom. Read only: to go back to one, send it as a change of the template (PATCH /api/v1/results/templates/[id]), which applies the branch's approval rule.
export const GET = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>(
    { of: async (_input, _req, ctx) => templateBranchId((await ctx.params).id), as: "administer", refuse: gone },
    async (_req, _auth, ctx) =>
      structureCall("RESULT_TEMPLATE_LOOKS", async () => {
        const { id } = await ctx.params;
        const branchId = await templateBranchId(id);
        const looks = branchId ? await looksOfTemplate(branchId, id) : null;
        return looks ? noStore(ok(looks)) : gone();
      }),
  ),
  { roles: [Role.ADMIN] },
);
