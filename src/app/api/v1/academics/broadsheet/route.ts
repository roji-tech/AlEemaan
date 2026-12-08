import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { broadsheetQuery, getBroadsheet } from "@/lib/academics/broadsheet";
import { structureCall } from "@/lib/academics/structure-http";

// GET /api/v1/academics/broadsheet?branchId=&sessionId=&periodId=&classArmId=&includeUnpublished=
// Combined results broadsheet for one class arm (one term or ALL terms combined). Administrators of the branch may open any arm and optionally preview unpublished marks;
// class teachers may open their own arms while the branch setting `classTeacherViewBroadsheet` is on (published results only).
export const GET = withAuth(
  validate(
    { query: broadsheetQuery },
    withBranch<Parsed<undefined, z.infer<typeof broadsheetQuery>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "staff-read" },
      async (_req, auth, _ctx, { query }, branch) =>
        structureCall("BROADSHEET_GET", async () =>
          ok({ broadsheet: await getBroadsheet({ userId: auth.userId, role: branch.role }, branch.branchId, query) }),
        ),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
