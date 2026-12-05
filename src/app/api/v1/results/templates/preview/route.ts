import { z } from "zod";
import { Role } from "@prisma/client";
import { ok, noStore } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { previewBranchTemplates } from "@/lib/results/template-preview";

// GET /api/v1/results/templates/preview?branchId=[&templateId=][&classGroupId=]   { previews }: the branch's report cards with empty scores (task 0160), all live templates or one, showing
// the chosen class of a template's. Read only; administrators of that branch and superadmins; another branch or an unknown template is a 404.
const id = z.string().trim().min(1).max(64);
const query = z.strictObject({ branchId: id, templateId: id.optional(), classGroupId: id.optional() });

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "administer" },
      async (_req, _auth, _ctx, { query }) =>
        structureCall("RESULT_TEMPLATE_PREVIEW", async () => {
          const previews = await previewBranchTemplates(query.branchId, query.templateId, query.classGroupId);
          return previews ? noStore(ok({ previews })) : notFound("Result template");
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
