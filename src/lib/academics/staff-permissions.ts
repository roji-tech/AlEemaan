import { Prisma, SettingScope, SettingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

// What a branch lets its staff and class teachers do (task 0139): one `SettingValue` row per branch and setting (scope BRANCH), no row meaning the default. Set by that branch's
// administrator or a superadmin (the route checks), and every change is audited in `SettingAudit` in the same transaction. A stored value that is not exactly `true` reads as off, so a
// damaged row can only ever take a permission away.

export const STAFF_PERMISSIONS = {
  /// Every member of staff of the branch sees every pupil of it. Off: only the pupils of the arms they are class teacher of or teach a subject to.
  viewAllPupils: { key: "staff.viewAllPupils", fallback: false },
  /// A class teacher corrects the names and details of the pupils of their own class (task 0142; lib/students/details.ts says which fields).
  classTeacherEditPupils: { key: "classTeacher.editPupils", fallback: true },
  /// A class teacher adds new pupils to their own class (task 0149); the route says which fields.
  classTeacherAddPupils: { key: "classTeacher.addPupils", fallback: true },
  /// A class teacher chooses which pupils of their class take each optional subject (task 0148).
  classTeacherChooseSubjects: { key: "classTeacher.chooseSubjects", fallback: true },
  /// A class teacher enters marks for every subject their class studies, not only the ones they are assigned to teach.
  classTeacherEnterMarks: { key: "classTeacher.enterMarks", fallback: false },
  /// A class teacher writes the teacher's remark on the report cards of their own class's pupils.
  classTeacherWriteRemarks: { key: "classTeacher.writeRemarks", fallback: true },
  /// A class teacher views and downloads the combined result broadsheet for their own class.
  classTeacherViewBroadsheet: { key: "classTeacher.viewBroadsheet", fallback: true },
  /// A class teacher downloads report cards for their entire class (or a filtered selection) in one PDF.
  classTeacherBulkDownloadCards: { key: "classTeacher.bulkDownloadCards", fallback: true },
  /// A class teacher adds the branch's subjects to their class.
  classTeacherAddSubjects: { key: "classTeacher.addSubjects", fallback: true },
  /// ... and may also take one from the school's subject catalogue, which gives the branch the subject. Only while the one above is on.
  classTeacherAddFromCatalogue: { key: "classTeacher.addFromCatalogue", fallback: true },
  /// A class teacher suggests a guardian for pupils of their own class, which an administrator approves (task 0194). Off unless the school turns it on: it handles families' contact details.
  classTeacherSuggestGuardians: { key: "classTeacher.suggestGuardians", fallback: false },
  /// Not a permission: administrators are also e-mailed (at most hourly per teacher) when a class teacher adds or changes a pupil (task 0153). The bell shows it either way.
  emailAdminsOfPupilChanges: { key: "notify.pupilChangesByEmail", fallback: true },
} as const;

export type StaffPermission = keyof typeof STAFF_PERMISSIONS;
export type StaffPermissions = Record<StaffPermission, boolean>;
export const STAFF_PERMISSION_NAMES = Object.keys(STAFF_PERMISSIONS) as StaffPermission[];

export const resolvePermission = (name: StaffPermission, row: { value: unknown } | undefined): boolean =>
  row === undefined ? STAFF_PERMISSIONS[name].fallback : row.value === true;

type Db = Pick<typeof prisma, "settingValue">;

async function rowsFor(db: Db, branchIds: readonly string[]) {
  return db.settingValue.findMany({
    where: {
      scope: SettingScope.BRANCH,
      branchId: { in: [...branchIds] },
      key: { in: STAFF_PERMISSION_NAMES.map((n) => STAFF_PERMISSIONS[n].key) },
    },
    select: { branchId: true, key: true, value: true },
  });
}

const read = (rows: Awaited<ReturnType<typeof rowsFor>>, branchId: string): StaffPermissions =>
  Object.fromEntries(
    STAFF_PERMISSION_NAMES.map((name) => [
      name,
      resolvePermission(
        name,
        rows.find((r) => r.branchId === branchId && r.key === STAFF_PERMISSIONS[name].key),
      ),
    ]),
  ) as StaffPermissions;

export async function staffPermissionsIn(branchIds: readonly string[]): Promise<Map<string, StaffPermissions>> {
  const rows = branchIds.length > 0 ? await rowsFor(prisma, branchIds) : [];
  return new Map(branchIds.map((id) => [id, read(rows, id)]));
}

export async function staffPermissionsOf(branchId: string): Promise<StaffPermissions> {
  return read(await rowsFor(prisma, [branchId]), branchId);
}

/// Stores the named settings and audits each one that changes. Nothing is written for a value that is already what applies.
export async function setStaffPermissions(
  branchId: string,
  patch: Partial<StaffPermissions>,
  actorUserId: string,
): Promise<{ permissions: StaffPermissions; changed: StaffPermission[] }> {
  return prisma.$transaction(async (tx) => {
    const before = read(await rowsFor(tx, [branchId]), branchId);
    const changed = STAFF_PERMISSION_NAMES.filter((n) => patch[n] !== undefined && patch[n] !== before[n]);
    for (const name of changed) {
      const key = STAFF_PERMISSIONS[name].key;
      const value = patch[name] as boolean;
      await tx.settingValue.upsert({
        where: { scope_branchId_key: { scope: SettingScope.BRANCH, branchId, key } },
        create: { scope: SettingScope.BRANCH, branchId, key, value, status: SettingStatus.APPROVED },
        update: { value, status: SettingStatus.APPROVED },
      });
      await tx.settingAudit.create({
        data: {
          settingKey: key,
          scope: SettingScope.BRANCH,
          branchId,
          actorUserId,
          oldValue: before[name] as Prisma.InputJsonValue,
          newValue: value as Prisma.InputJsonValue,
          action: "CHANGED",
        },
      });
    }
    return { permissions: read(await rowsFor(tx, [branchId]), branchId), changed };
  });
}
