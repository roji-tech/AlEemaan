import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adminScope, branchIdsFor } from "@/lib/auth/branch-access";
import { approverScope } from "@/lib/academics/approver-scope";
import { staffPermissionsIn, staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { teachingArms } from "@/lib/academics/teaching";
import { isHiddenArm } from "@/lib/academics/class-label";

// WHICH pupils a member of staff may read (task 0139). Whether they may read a BRANCH is `branchIdsFor` / `resolveBranchRole`, as before; this narrows inside it. An administrator of the
// branch (and a superadmin) reads every pupil. Other staff read every pupil only while the branch's "staff see every pupil" setting is on; otherwise the live pupils placed, in the active
// session, in an arm they are class teacher of or teach a subject to - none, if they have no such arm. Every screen that shows pupils by name to staff asks here, so they cannot drift.

/// A pupil's place now: an active enrolment in the active session.
export const CURRENT_PLACE = {
  status: "ACTIVE",
  session: { status: "ACTIVE", archivedAt: null },
} as const satisfies Prisma.StudentEnrollmentWhereInput;

/// The enrolments that are in one of these arms: linked to it, or an older record that only names its class and arm. Who may read a pupil and whose register someone keeps are
/// asked the same way, so a pupil shown on a register can always be opened.
export function placedIn(
  arms: readonly { branchId: string; armId: string; className: string; armName: string }[],
): Prisma.StudentEnrollmentWhereInput {
  return {
    OR: [
      { classArmId: { in: arms.map((a) => a.armId) } },
      ...arms.map((a) => ({
        branchId: a.branchId,
        classArmId: null,
        className: a.className,
        // The hidden default arm of a class without arms is the whole class: an older record names no arm.
        ...(isHiddenArm(a.armName) ? { OR: [{ arm: null }, { arm: "" }] } : { arm: a.armName }),
      })),
    ],
  };
}

/// `null` when the person may read every pupil of the branches they belong to; otherwise a condition that MUST be ANDed into the pupil query.
export async function pupilRestriction(userId: string): Promise<Prisma.StudentRecordWhereInput | null> {
  const [visible, scope] = await Promise.all([branchIdsFor(userId), adminScope(userId)]);
  if (scope.superAdmin || visible === "all") return null;
  const asStaff = visible.filter((id) => !scope.branchIds.includes(id));
  if (asStaff.length === 0) return null;
  const permissions = await staffPermissionsIn(asStaff);
  const narrowed = asStaff.filter((id) => !permissions.get(id)!.viewAllPupils);
  if (narrowed.length === 0) return null;
  const arms = await teachingArms(userId, narrowed);
  return {
    OR: [
      { branchId: { in: visible.filter((id) => !narrowed.includes(id)) } },
      {
        branchId: { in: narrowed },
        archivedAt: null,
        enrollments: { some: { AND: [CURRENT_PLACE, placedIn(arms)] } },
      },
    ],
  };
}

/// May this person read this pupil (the caller has already checked the branch).
export async function mayViewPupil(userId: string, studentId: string): Promise<boolean> {
  const restriction = await pupilRestriction(userId);
  if (!restriction) return true;
  return (await prisma.studentRecord.count({ where: { AND: [{ id: studentId }, restriction] } })) > 0;
}

/// A pupil's results and report card: whoever may read the pupil, and a results approver whose scope reaches a class the pupil has been in (they must read what they approve).
export async function mayReadPupilResults(userId: string, branchId: string, role: Role, studentId: string): Promise<boolean> {
  if (role === Role.ADMIN) return true;
  if (await mayViewPupil(userId, studentId)) return true;
  const approver = await approverScope(branchId, userId);
  if (!approver.approver) return false;
  if (approver.general) return true;
  return (await prisma.studentEnrollment.count({ where: { branchId, studentId, classArmId: { in: [...approver.armIds] } } })) > 0;
}

/// The arms of a branch whose pupils this person may list, or `null` for all of them. Same people as `mayReadPupilResults`.
export async function viewableArmIds(userId: string, branchId: string, role: Role): Promise<string[] | null> {
  if (role === Role.ADMIN) return null;
  if ((await staffPermissionsOf(branchId)).viewAllPupils) return null;
  const [arms, approver] = await Promise.all([teachingArms(userId, [branchId]), approverScope(branchId, userId)]);
  if (approver.approver && approver.general) return null;
  return [...new Set([...arms.map((a) => a.armId), ...(approver.approver ? approver.armIds : [])])];
}
