import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { READ_ROLES, structureCall } from "@/lib/academics/structure-http";
import { schoolDaysOf, setSchoolDays } from "@/lib/academics/school-days-setting";

// The days of the week a branch holds classes (task 0200; setting `calendar.schoolDays`, Monday to Friday until changed). Days: 1 Monday to 7 Sunday.
//
// GET /api/v1/settings/school-days?branchId=          the days. Any staff role held IN that branch; another branch's id is a 404.
// PUT /api/v1/settings/school-days { branchId, days }  at least one day. Administrators of that branch (a branch named in the body that is not theirs: 403) and superadmins.
//                                                     Audited in SettingAudit when it changes.
const query = z.object({ branchId: z.string().min(1, "branchId is required") });
const body = z.strictObject({
  branchId: z.string().min(1, "branchId is required"),
  days: z.array(z.number().int().min(1).max(7)).min(1, "Choose at least one day.").max(7),
});

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "staff-read" },
      async (_req, _auth, _ctx, { query }) =>
        structureCall("SETTINGS_SCHOOL_DAYS_GET", async () => ok({ branchId: query.branchId, days: await schoolDaysOf(query.branchId) })),
    ),
  ),
  { roles: READ_ROLES },
);

export const PUT = withAuth(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, unknown>(
      { of: ({ body }) => body.branchId, as: "administer", where: "body" },
      async (_req, auth, _ctx, { body }) =>
        structureCall("SETTINGS_SCHOOL_DAYS_PUT", async () => {
          const change = await setSchoolDays(body.branchId, body.days, auth.userId);
          return ok({ branchId: body.branchId, days: change.after, changed: change.changed });
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
