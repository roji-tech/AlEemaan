import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { setStaffPermissions, staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { structureCall } from "@/lib/academics/structure-http";

// What a branch lets its staff and class teachers do (task 0139).
//
// GET /api/v1/settings/staff-permissions?branchId=   the settings as they apply. Administrators of the branch and superadmins.
// PUT /api/v1/settings/staff-permissions { branchId, viewAllPupils?, classTeacherEditPupils?, classTeacherAddPupils?, classTeacherEnterMarks?, classTeacherAddSubjects?, classTeacherAddFromCatalogue? }   changes the named ones. Same people (a branch named in the
//   body that is not theirs: 403). Each change is audited in SettingAudit.
const query = z.object({ branchId: z.string().min(1, "branchId is required") });
const body = z
  .strictObject({
    branchId: z.string().min(1, "branchId is required"),
    viewAllPupils: z.boolean().optional(),
    classTeacherEditPupils: z.boolean().optional(),
    classTeacherAddPupils: z.boolean().optional(),
    classTeacherChooseSubjects: z.boolean().optional(),
    classTeacherEnterMarks: z.boolean().optional(),
    classTeacherWriteRemarks: z.boolean().optional(),
    classTeacherViewBroadsheet: z.boolean().optional(),
    classTeacherBulkDownloadCards: z.boolean().optional(),
    classTeacherAddSubjects: z.boolean().optional(),
    classTeacherAddFromCatalogue: z.boolean().optional(),
    classTeacherSuggestGuardians: z.boolean().optional(),
    emailAdminsOfPupilChanges: z.boolean().optional(),
  })
  .refine((b) => Object.keys(b).length > 1, { message: "Name a setting to change." });

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "administer" },
      async (_req, _auth, _ctx, { query }) =>
        structureCall("SETTINGS_STAFF_PERMISSIONS_GET", async () =>
          ok({ branchId: query.branchId, permissions: await staffPermissionsOf(query.branchId) }),
        ),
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
        structureCall("SETTINGS_STAFF_PERMISSIONS_PUT", async () => {
          const { branchId, ...patch } = body;
          const saved = await setStaffPermissions(branchId, patch, auth.userId);
          return ok({ branchId, permissions: saved.permissions, changed: saved.changed });
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
