import { prisma } from "@/lib/db";
import { offeredTo, offeringRule } from "@/lib/academics/arm-subjects";
import { classLabel } from "@/lib/academics/class-label";
import { ConflictError, addOfferings } from "@/lib/academics/structure";
import { addEntriesToBranch, availableForBranch } from "@/lib/academics/subject-catalog";
import { LIVE_STAFF } from "@/lib/drafts/live";

// Adding subjects to a class (task 0139): from the branch's own subjects, or from the school's subject catalogue - which first gives the branch the subject (as an administrator taking it
// would: a same-name subject is linked, never duplicated) and then the class. Who may do either is the route's question. Nothing is ever removed or reordered here.

/// What the "Add subjects" window offers: the branch's live subjects the class does not study, and the catalogue entries the branch does not have at all (one it has under that name is
/// already in the first list).
export async function classSubjectChoices(branchId: string, classGroupId: string, withCatalogue: boolean) {
  const [branch, catalogue] = await Promise.all([
    prisma.subject.findMany({
      where: { branchId, archivedAt: null, offerings: { none: { classGroupId } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    withCatalogue ? availableForBranch(branchId) : [],
  ]);
  return { branch, catalogue: catalogue.filter((e) => !e.linksExisting).map((e) => ({ id: e.id, name: e.name })) };
}

export async function addClassSubjects(
  actorUserId: string,
  branchId: string,
  classGroupId: string,
  chosen: { subjectIds: string[]; catalogIds: string[] },
): Promise<number | null> {
  const subjectIds = [...new Set(chosen.subjectIds)];
  const catalogIds = [...new Set(chosen.catalogIds)];
  // Every id is checked before anything is written, so a bad one refuses the whole request. (A catalogue entry whose name the branch already uses for another subject is only found on
  // adding it: the request is refused and the class gets none, though entries taken before it stay subjects of the branch.)
  const [subjects, entries] = await Promise.all([
    prisma.subject.count({ where: { id: { in: subjectIds }, branchId, archivedAt: null } }),
    prisma.subjectCatalog.count({ where: { id: { in: catalogIds }, archivedAt: null } }),
  ]);
  if (subjects !== subjectIds.length) throw new ConflictError("Some of those subjects do not exist in this branch (or are archived).");
  if (entries !== catalogIds.length) throw new ConflictError("Some of those catalogue subjects no longer exist.");
  if (catalogIds.length > 0) {
    const results = await addEntriesToBranch(actorUserId, branchId, catalogIds);
    const refused = results.filter((r) => r.result === "clash" || r.result === "gone");
    if (refused.length > 0)
      throw new ConflictError(
        `${refused.map((r) => r.name ?? "A subject").join(", ")} could not be taken from the catalogue: the branch already uses that name for another subject. An administrator can sort it out.`,
      );
  }
  const taken =
    catalogIds.length > 0
      ? await prisma.subject.findMany({ where: { branchId, catalogId: { in: catalogIds }, archivedAt: null }, select: { id: true } })
      : [];
  const added = await addOfferings(actorUserId, classGroupId, [...new Set([...subjectIds, ...taken.map((s) => s.id)])]);
  return added ? added.length : null;
}

const personName = (p: { title: string | null; firstName: string; lastName: string }) =>
  [p.title, p.firstName, p.lastName].filter(Boolean).join(" ");

/// One line of "who teaches this": a subject in an arm, and the people assigned to it. `title` is what differs between the lines (the subject for a class, the class for a subject).
export type TeacherRow = {
  armId: string;
  subjectId: string;
  title: string;
  teachers: { assignmentId: string; staffId: string; name: string }[];
};
export type Teachers = { rows: TeacherRow[]; staff: { id: string; name: string; signsIn: boolean }[] };

/// The branch's staff who may be assigned: live, not drafts. `signsIn` false = no account linked yet, so nothing would show for them.
async function assignable(branchId: string): Promise<Teachers["staff"]> {
  const staff = await prisma.staffRecord.findMany({
    where: { branchId, ...LIVE_STAFF },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
    select: { id: true, title: true, firstName: true, lastName: true, userId: true },
  });
  return staff.map((p) => ({ id: p.id, name: personName(p), signsIn: p.userId !== null }));
}

const assignmentsWhere = (branchId: string, where: { classArmId?: string; subjectId?: string }) =>
  prisma.staffSubjectAssignment.findMany({
    where: { branchId, ...where, staffRecord: { archivedAt: null } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      subjectId: true,
      classArmId: true,
      staffRecordId: true,
      staffRecord: { select: { title: true, firstName: true, lastName: true } },
    },
  });

const teachersOf = (assignments: Awaited<ReturnType<typeof assignmentsWhere>>, armId: string, subjectId: string) =>
  assignments
    .filter((a) => a.classArmId === armId && a.subjectId === subjectId)
    .map((a) => ({ assignmentId: a.id, staffId: a.staffRecordId, name: personName(a.staffRecord) }));

/// Every subject of one arm's class with who teaches it there. `null` for an arm that is not a live arm of this branch.
export async function armSubjectTeachers(branchId: string, classArmId: string): Promise<Teachers | null> {
  const arm = await prisma.classArm.findFirst({
    where: { id: classArmId, branchId, archivedAt: null },
    select: { classGroupId: true, categoryId: true },
  });
  if (!arm) return null;
  const [offerings, assignments, staff] = await Promise.all([
    prisma.subjectOffering.findMany({
      where: { branchId, classGroupId: arm.classGroupId, subject: { archivedAt: null } },
      orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }],
      select: { ...offeringRule, subject: { select: { id: true, name: true } } },
    }),
    assignmentsWhere(branchId, { classArmId }),
    assignable(branchId),
  ]);
  return {
    // Task 0162: only the subjects this arm's category studies.
    rows: offerings
      .filter((o) => offeredTo(o, arm.categoryId))
      .map(({ subject }) => ({
        armId: classArmId,
        subjectId: subject.id,
        title: subject.name,
        teachers: teachersOf(assignments, classArmId, subject.id),
      })),
    staff,
  };
}

/// Every arm of every class that studies one subject, with who teaches it there. `null` for a subject that is not a live subject of this branch.
export async function subjectArmTeachers(branchId: string, subjectId: string): Promise<Teachers | null> {
  const subject = await prisma.subject.findFirst({ where: { id: subjectId, branchId, archivedAt: null }, select: { id: true } });
  if (!subject) return null;
  const [offerings, assignments, staff] = await Promise.all([
    prisma.subjectOffering.findMany({
      where: { branchId, subjectId, classGroup: { archivedAt: null } },
      orderBy: [{ classGroup: { sortOrder: "asc" } }, { classGroup: { name: "asc" } }],
      select: {
        ...offeringRule,
        classGroup: {
          select: {
            name: true,
            arms: {
              where: { archivedAt: null },
              orderBy: { name: "asc" },
              select: { id: true, name: true, isDefault: true, categoryId: true },
            },
          },
        },
      },
    }),
    assignmentsWhere(branchId, { subjectId }),
    assignable(branchId),
  ]);
  return {
    // Task 0162: only the arms whose category studies this subject.
    rows: offerings.flatMap((offering) =>
      offering.classGroup.arms
        .filter((a) => offeredTo(offering, a.categoryId))
        .map((a) => ({
          armId: a.id,
          subjectId,
          title: classLabel(offering.classGroup.name, a),
          teachers: teachersOf(assignments, a.id, subjectId),
        })),
    ),
    staff,
  };
}
