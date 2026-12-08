import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { broadsheetOptions, broadsheetOptionsQuery } from "@/lib/academics/broadsheet";
import { structureCall } from "@/lib/academics/structure-http";

// GET /api/v1/academics/broadsheet/options?branchId=   the sessions, terms, and class arms whose combined broadsheet this person may open.
export const GET = withAuth(
  validate(
    { query: broadsheetOptionsQuery },
    withBranch<Parsed<undefined, z.infer<typeof broadsheetOptionsQuery>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "staff-read" },
      async (_req, auth, _ctx, { query }, branch) =>
        structureCall("BROADSHEET_OPTIONS", async () => ok(await broadsheetOptions(auth.userId, branch.role, query.branchId))),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
