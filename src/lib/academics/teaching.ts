import { prisma } from "@/lib/db";
import { classLabel } from "@/lib/academics/class-label";

// Who teaches what (task 0139): the ONE place that answers it, from the staff record linked to the person's account. An arm is theirs when they are its class teacher or are assigned a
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
const armSelect = { id: true, name: true, branchId: true, classGroup: { select: { id: true, name: true, sortOrder: true } } } as const;

export async function teachingArms(userId: string, branches: "all" | readonly string[]): Promise<TeachingArm[]> {
  if (branches !== "all" && branches.length === 0) return [];
  const inBranches = branches === "all" ? {} : { branchId: { in: [...branches] } };
  const me = { userId, archivedAt: null };
  const [own, assigned] = await Promise.all([
    prisma.classArm.findMany({ where: { ...inBranches, ...liveArm, classTeacher: me }, select: armSelect }),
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
  for (const row of assigned) at(row.classArm).subjects.push(row.subject);
  return [...found.values()]
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ order, ...arm }) => {
      void order;
      return { ...arm, subjects: arm.subjects.sort((a, b) => a.name.localeCompare(b.name)) };
    });
}

/// Is this person the class teacher of this arm (of this branch)?
export async function isClassTeacherOf(userId: string, branchId: string, classArmId: string): Promise<boolean> {
  const arm = await prisma.classArm.findFirst({
    where: { id: classArmId, branchId, ...liveArm, classTeacher: { userId, branchId, archivedAt: null } },
    select: { id: true },
  });
  return arm !== null;
}
