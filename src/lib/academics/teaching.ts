import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { classLabel } from "@/lib/academics/class-label";
import { subjectsOfArms } from "@/lib/academics/arm-subjects";

// Who teaches what (task 0139): the ONE place that answers it, from the staff record linked to the person's account. An arm is theirs when they are one of its class teachers or are assigned a
// subject in it. Live records only: an archived staff record, arm, class or subject gives nothing. The caller decides which branches count (the person's staff branches), so a membership
// that has been deactivated gives nothing either.

export type TeachingArm = {
  branchId: string;
  armId: string;
  classGroupId: string;
  /// "JSS 1 Gold", or the class's name alone when it is used without arms.
  label: string;
  /// The class's and the arm's own names, as older enrolment records name them.
  className: string;
  armName: string;
  isClassTeacher: boolean;
  /// The subjects the person is assigned to teach this arm.
  subjects: { id: string; name: string }[];
};

const liveArm = { archivedAt: null, classGroup: { archivedAt: null } } as const;
/// The arms this staff member is a class teacher of (task 0152): the one who signs its report cards (`classTeacherId`), or another one. Every class teacher may do the same things.
export const classTeacherIs = (staff: Prisma.StaffRecordWhereInput): Prisma.ClassArmWhereInput => ({
  OR: [{ classTeacher: { is: staff } }, { coTeachers: { some: { staffRecord: staff } } }],
});
const armSelect = { id: true, name: true, branchId: true, classGroup: { select: { id: true, name: true, sortOrder: true } } } as const;

export async function teachingArms(userId: string, branches: "all" | readonly string[]): Promise<TeachingArm[]> {
  if (branches !== "all" && branches.length === 0) return [];
  const inBranches = branches === "all" ? {} : { branchId: { in: [...branches] } };
  const me = { userId, archivedAt: null };
  const [own, assigned] = await Promise.all([
    prisma.classArm.findMany({ where: { ...inBranches, ...liveArm, ...classTeacherIs(me) }, select: armSelect }),
    prisma.staffSubjectAssignment.findMany({
      where: { ...inBranches, staffRecord: me, subject: { archivedAt: null }, classArm: liveArm },
      select: { subject: { select: { id: true, name: true } }, classArm: { select: armSelect } },
    }),
  ]);
  type Arm = (typeof own)[number];
  const found = new Map<string, TeachingArm & { order: number }>();
  const at = (arm: Arm) => {
    const known = found.get(arm.id);
    if (known) return known;
    const made = {
      branchId: arm.branchId,
      armId: arm.id,
      classGroupId: arm.classGroup.id,
      label: classLabel(arm.classGroup.name, arm),
      className: arm.classGroup.name,
      armName: arm.name,
      order: arm.classGroup.sortOrder,
      isClassTeacher: false,
      subjects: [] as { id: string; name: string }[],
    };
    found.set(arm.id, made);
    return made;
  };
  for (const arm of own) at(arm).isClassTeacher = true;
  // Task 0162: an assignment left behind on a subject the arm's category no longer studies gives no subject to mark.
  const rules = await subjectsOfArms([...new Set(assigned.map((row) => row.classArm.id))]);
  for (const row of assigned) {
    const arm = at(row.classArm);
    if (!rules.get(row.classArm.id)?.excluded.has(row.subject.id)) arm.subjects.push(row.subject);
  }
  return [...found.values()]
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ order, ...arm }) => {
      void order;
      return { ...arm, subjects: arm.subjects.sort((a, b) => a.name.localeCompare(b.name)) };
    });
}

const teacherSelect = { id: true, title: true, firstName: true, lastName: true, userId: true, archivedAt: true } as const;
/// What to read of an arm to know all its class teachers; `classTeachersOf` makes them one list.
export const classTeacherSelect = {
  classTeacher: { select: teacherSelect },
  coTeachers: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { staffRecord: { select: teacherSelect } } },
} satisfies Prisma.ClassArmSelect;

/// An arm's live class teachers, the one who signs its report cards first (`signs`).
export function classTeachersOf<T extends { id: string; archivedAt: Date | null }>(arm: {
  classTeacher: T | null;
  coTeachers: { staffRecord: T }[];
}): (T & { signs: boolean })[] {
  const signer = arm.classTeacher ? [{ ...arm.classTeacher, signs: true }] : [];
  const others = arm.coTeachers.filter((c) => c.staffRecord.id !== arm.classTeacher?.id).map((c) => ({ ...c.staffRecord, signs: false }));
  return [...signer, ...others].filter((t) => t.archivedAt === null);
}

/// Is this person a class teacher of this arm (of this branch)?
export async function isClassTeacherOf(userId: string, branchId: string, classArmId: string): Promise<boolean> {
  const arm = await prisma.classArm.findFirst({
    where: { id: classArmId, branchId, ...liveArm, ...classTeacherIs({ userId, branchId, archivedAt: null }) },
    select: { id: true },
  });
  return arm !== null;
}
