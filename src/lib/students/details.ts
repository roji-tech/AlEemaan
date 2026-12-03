import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adminScope, mayAdminister, resolveBranchRole } from "@/lib/auth/branch-access";
import { staffPermissionsIn, staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { teachingArms } from "@/lib/academics/teaching";
import { studentUpdateSchema } from "@/lib/students/service";
import { CURRENT_PLACE, placedIn } from "@/lib/students/visibility";

// A pupil's personal details, corrected from the pupil's own page (task 0142): by an administrator of the branch, or by the pupil's class teacher while the branch lets class teachers.

/// The ONLY fields this path takes, with the same rules as the administrator's edit. Strict: anything else (admission number, class, guardian, draft) is refused, not ignored.
export const detailsInput = z.strictObject(
  studentUpdateSchema.pick({
    firstName: true,
    middleName: true,
    lastName: true,
    arabicText: true,
    gender: true,
    dateOfBirth: true,
    residence: true,
    allowDuplicate: true,
  }).shape,
);

export type DetailsEditor = "ADMIN" | "CLASS_TEACHER";

/// Who this person is to this pupil for correcting details, or `null` when they may not. A class teacher is the class teacher of the arm the pupil is placed in NOW; an archived pupil
/// or a draft is the office's. The caller has already established that the person may read the pupil.
export async function detailsEditor(
  userId: string,
  pupil: { id: string; branchId: string; archived: boolean; isDraft: boolean },
): Promise<DetailsEditor | null> {
  const role = await resolveBranchRole(userId, pupil.branchId);
  if (!role) return null;
  if (role === Role.ADMIN) return "ADMIN";
  if (pupil.archived || pupil.isDraft) return null;
  if (!(await staffPermissionsOf(pupil.branchId)).classTeacherEditPupils) return null;
  const own = (await teachingArms(userId, [pupil.branchId])).filter((a) => a.isClassTeacher);
  if (own.length === 0) return null;
  const placed = await prisma.studentRecord.count({
    where: { id: pupil.id, enrollments: { some: { AND: [CURRENT_PLACE, placedIn(own)] } } },
  });
  return placed > 0 ? "CLASS_TEACHER" : null;
}

/// Of these pupils, the ones this person corrects as their class teacher: `detailsEditor`'s rule, asked once for a whole page of the list. Pupils of a branch the person administers are
/// left out: the list gives an administrator its own, fuller, edit.
export async function pupilsCorrectedByClassTeacher(
  userId: string,
  pupils: readonly { id: string; branchId: string; archived: boolean; isDraft: boolean }[],
): Promise<Set<string>> {
  const scope = await adminScope(userId);
  const candidates = pupils.filter((p) => !p.archived && !p.isDraft && !mayAdminister(scope, p.branchId));
  if (candidates.length === 0) return new Set();
  const branchIds = [...new Set(candidates.map((p) => p.branchId))];
  const permissions = await staffPermissionsIn(branchIds);
  const open = branchIds.filter((id) => permissions.get(id)!.classTeacherEditPupils);
  if (open.length === 0) return new Set();
  const own = (await teachingArms(userId, open)).filter((a) => a.isClassTeacher);
  if (own.length === 0) return new Set();
  const placed = await prisma.studentRecord.findMany({
    where: {
      id: { in: candidates.map((p) => p.id) },
      branchId: { in: open },
      enrollments: { some: { AND: [CURRENT_PLACE, placedIn(own)] } },
    },
    select: { id: true },
  });
  return new Set(placed.map((p) => p.id));
}
