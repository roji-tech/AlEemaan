import { z } from "zod";
import { ok, noStore } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth } from "@/lib/auth/with-auth";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { previewSchoolTemplates } from "@/lib/results/template-preview";

// GET /api/v1/school-templates/preview[?templateId=]   { previews }: the school-wide report cards with empty scores (task 0160), all live ones or one. Read only; SUPERADMIN only.
const query = z.strictObject({ templateId: z.string().trim().min(1).max(64).optional() });

export const GET = withAuth(
  validate({ query }, async (_req, _auth, _ctx, { query }) =>
    structureCall("SCHOOL_TEMPLATE_PREVIEW", async () => {
      const previews = await previewSchoolTemplates(query.templateId);
      return previews ? noStore(ok({ previews })) : notFound("School template");
    }),
  ),
  { superAdmin: true },
);
