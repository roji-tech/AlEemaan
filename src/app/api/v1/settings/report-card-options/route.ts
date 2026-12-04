import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { setShowsNotOffered, showsNotOffered } from "@/lib/academics/not-offered";
import { structureCall } from "@/lib/academics/structure-http";

// What a branch's report cards print (task 0148).
//
// GET /api/v1/settings/report-card-options?branchId=          { showNotOffered }
// PUT /api/v1/settings/report-card-options { branchId, showNotOffered }
// Administrators of the branch and superadmins; a branch named in a body that is not theirs is 403. Each change is audited in SettingAudit.
const query = z.object({ branchId: z.string().min(1, "branchId is required") });
const body = z.strictObject({ branchId: z.string().min(1, "branchId is required"), showNotOffered: z.boolean() });

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "administer" },
      async (_req, _auth, _ctx, { query }) =>
        structureCall("SETTINGS_REPORT_CARD_OPTIONS_GET", async () => ok({ showNotOffered: await showsNotOffered(query.branchId) })),
    ),
  ),
  { roles: [Role.ADMIN] },
);

export const PUT = withAuth(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, unknown>(
      { of: ({ body }) => body.branchId, as: "administer", where: "body" },
      async (_req, auth, _ctx, { body }) =>
        structureCall("SETTINGS_REPORT_CARD_OPTIONS_PUT", async () =>
          ok({ showNotOffered: await setShowsNotOffered(body.branchId, body.showNotOffered, auth.userId) }),
        ),
    ),
  ),
  { roles: [Role.ADMIN] },
);
