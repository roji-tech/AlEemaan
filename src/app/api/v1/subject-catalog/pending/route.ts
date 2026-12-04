import { ok } from "@/lib/api/envelope";
import { withAuth } from "@/lib/auth/with-auth";
import { structureCall } from "@/lib/academics/structure-http";
import { listPending } from "@/lib/academics/subject-catalog-pending";

// GET /api/v1/subject-catalog/pending   (task 0157) The new branch subjects waiting for approval into the catalogue, one for each name, with the branches that have it. SUPERADMIN only.
export const GET = withAuth(async () => structureCall("SUBJECT_CATALOG_PENDING", async () => ok({ pending: await listPending() })), {
  superAdmin: true,
});
