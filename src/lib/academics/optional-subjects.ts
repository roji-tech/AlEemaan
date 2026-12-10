import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ConflictError } from "@/lib/academics/structure";
import { offeredTo, offeringRule, subjectsOfArm, subjectsOfArms } from "@/lib/academics/arm-subjects";
import { LIVE_PUPIL, NOT_DRAFT } from "@/lib/drafts/live";
import { CURRENT_PLACE } from "@/lib/students/visibility";

// Optional subjects (task 0148). A pupil takes a subject their ARM studies (task 0162, `arm-subjects.ts`) when it is required for the arm, or when it is optional for it and chosen on their
// enrolment for that session (`EnrollmentOptionalSubject`). This is the one place that answers who takes what. Choices are added and removed link by link, never replaced as a list.

type Db = Prisma.TransactionClient | typeof prisma;

const optionalOf = (studied: Map<string, boolean>) => new Set([...studied].filter(([, optional]) => optional).map(([id]) => id));

/// The subjects an arm studies as optional.
export async function optionalSubjectIds(classArmId: string, db: Db = prisma): Promise<Set<string>> {
  return optionalOf((await subjectsOfArm(classArmId, db)).studied);
}

/// The class's subjects the pupil does NOT take (task 0159, what the portal hides): `unchosen` are optional for the arm and not chosen on this enrolment; `excluded` are not for the arm's
/// category at all (task 0162), which is never called "Not offered".
export async function notTakenSubjectIds(
  branchId: string,
  classArmId: string,
  enrollmentId: string,
  db: Db = prisma,
): Promise<{ unchosen: string[]; excluded: string[] }> {
  const { studied, excluded } = await subjectsOfArm(classArmId, db);
  const optional = optionalOf(studied);
  if (optional.size > 0) {
    const chosen = await db.enrollmentOptionalSubject.findMany({
      where: { branchId, enrollmentId, subjectId: { in: [...optional] } },
      select: { subjectId: true },
    });
    for (const c of chosen) optional.delete(c.subjectId);
  }
  return { unchosen: [...optional], excluded: [...excluded] };
}

/// The pupils who chose each of these subjects, among those enrolled in the arm for the session.
export async function takersOf(
  branchId: string,
  sessionId: string,
  classArmId: string,
  subjectIds: readonly string[],
  db: Db = prisma,
): Promise<Map<string, Set<string>>> {
  const takers = new Map(subjectIds.map((id) => [id, new Set<string>()]));
  if (subjectIds.length === 0) return takers;
  const rows = await db.enrollmentOptionalSubject.findMany({
    where: { branchId, subjectId: { in: [...subjectIds] }, enrollment: { sessionId, classArmId } },
    select: { subjectId: true, enrollment: { select: { studentId: true } } },
  });
  for (const r of rows) takers.get(r.subjectId)!.add(r.enrollment.studentId);
  return takers;
}

/// For counting marks now: how many pupils of each arm take each OPTIONAL subject, keyed `armId|subjectId`. A pair that is not here is taken by the whole arm.
export async function optionalCounts(armIds: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const subjectIds = new Set<string>();
  for (const [armId, { studied }] of await subjectsOfArms(armIds))
    for (const subjectId of optionalOf(studied)) {
      counts.set(`${armId}|${subjectId}`, 0);
      subjectIds.add(subjectId);
    }
  if (subjectIds.size === 0) return counts;
  const chosen = await prisma.enrollmentOptionalSubject.findMany({
    where: {
      subjectId: { in: [...subjectIds] },
      enrollment: { ...CURRENT_PLACE, classArmId: { in: [...armIds] }, student: LIVE_PUPIL },
    },
    select: { subjectId: true, enrollment: { select: { classArmId: true } } },
  });
  for (const c of chosen) {
    const key = `${c.enrollment.classArmId}|${c.subjectId}`;
    if (counts.has(key)) counts.set(key, counts.get(key)! + 1);
  }
  return counts;
}

const activeSession = (branchId: string, db: Db) =>
  db.academicSession.findFirst({
    where: { branchId, status: "ACTIVE", archivedAt: null },
    select: { id: true, label: true, startDate: true },
  });

const liveArm = (branchId: string, classArmId: string, db: Db) =>
  db.classArm.findFirst({
    where: { id: classArmId, branchId, archivedAt: null, classGroup: { archivedAt: null } },
    select: { id: true, classGroupId: true, categoryId: true },
  });

/// A mark that is not published yet holds the choice in place, so no pupil is left with unfinished marks in a subject they are said not to take.
const UNPUBLISHED = ["DRAFT", "SUBMITTED", "APPROVED"] as const;

/// What each pupil had chosen the session before this one (their latest earlier enrolment, in whichever arm it was).
async function choicesBefore(branchId: string, studentIds: string[], startDate: Date) {
  const rows = await prisma.studentEnrollment.findMany({
    where: { branchId, studentId: { in: studentIds }, session: { startDate: { lt: startDate } } },
    orderBy: [{ session: { startDate: "desc" } }, { id: "desc" }],
    distinct: ["studentId"],
    select: { studentId: true, optionalSubjects: { select: { subjectId: true } } },
  });
  return new Map(rows.map((r) => [r.studentId, r.optionalSubjects.map((c) => c.subjectId)]));
}

/// One arm's optional subjects, its pupils of the active session, what each has chosen (now, and the session before), and which choices unpublished marks hold. With them, what the count
/// per pupil needs: how many subjects the arm studies as required, and its category's fewest and most. `null`: no such arm.
export async function armChoices(branchId: string, classArmId: string) {
  const arm = await liveArm(branchId, classArmId, prisma);
  if (!arm) return null;
  const [session, offerings] = await Promise.all([
    activeSession(branchId, prisma),
    prisma.subjectOffering.findMany({
      where: { branchId, classGroupId: arm.classGroupId, subject: { archivedAt: null } },
      orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }],
      select: { ...offeringRule, subject: { select: { id: true, name: true } } },
    }),
  ]);
  const studied = offerings.map((o) => ({ subject: o.subject, how: offeredTo(o, arm.categoryId) })).filter((o) => o.how);
  const subjects = studied.filter((o) => o.how!.optional).map((o) => o.subject);
  const required = studied.length - subjects.length;
  const found = arm.categoryId
    ? await prisma.classCategory.findFirst({
        where: { id: arm.categoryId, branchId, archivedAt: null },
        select: { name: true, minSubjects: true, maxSubjects: true },
      })
    : null;
  const category = found && { name: found.name, min: found.minSubjects, max: found.maxSubjects };
  if (!session) return { session: null, subjects, required, category, pupils: [] };
  const enrolments = await prisma.studentEnrollment.findMany({
    where: { branchId, sessionId: session.id, classArmId, status: "ACTIVE", student: LIVE_PUPIL },
    orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }, { student: { id: "asc" } }],
    select: {
      student: { select: { id: true, firstName: true, middleName: true, lastName: true, admissionNo: true } },
      optionalSubjects: { select: { subjectId: true } },
    },
  });
  const held = await prisma.result.findMany({
    where: {
      branchId,
      subjectId: { in: subjects.map((s) => s.id) },
      studentId: { in: enrolments.map((e) => e.student.id) },
      status: { in: [...UNPUBLISHED] },
      period: { sessionId: session.id },
    },
    select: { studentId: true, subjectId: true },
  });
  const before = await choicesBefore(
    branchId,
    enrolments.map((e) => e.student.id),
    session.startDate,
  );
  const stillOptional = new Set(subjects.map((s) => s.id));
  return {
    session: session.label,
    subjects,
    required,
    category,
    pupils: enrolments.map(({ student, optionalSubjects }) => ({
      id: student.id,
      name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(" "),
      admissionNo: student.admissionNo,
      chosen: optionalSubjects.map((c) => c.subjectId),
      previous: (before.get(student.id) ?? []).filter((id) => stillOptional.has(id)),
      held: [...new Set(held.filter((r) => r.studentId === student.id).map((r) => r.subjectId))],
    })),
  };
}

const link = z.strictObject({ studentId: z.string().min(1), subjectId: z.string().min(1) });
export const choicesInput = z
  .strictObject({ add: z.array(link).max(2000).default([]), remove: z.array(link).max(2000).default([]) })
  .refine((b) => b.add.length + b.remove.length > 0, "Nothing to change.");

/// Adds and removes choices for one arm in the active session, all or nothing. Every pupil must be in the arm and every subject optional for its class; a choice an unpublished mark holds
/// cannot be removed. `null`: no such arm.
export async function changeChoices(actorUserId: string, branchId: string, classArmId: string, input: z.infer<typeof choicesInput>) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`optional:${classArmId}`}::text))`;
    const arm = await liveArm(branchId, classArmId, tx);
    if (!arm) return null;
    const session = await activeSession(branchId, tx);
    if (!session) throw new ConflictError("This branch has no active session, so nothing can be chosen.");
    const optional = await optionalSubjectIds(classArmId, tx);
    const enrolments = await tx.studentEnrollment.findMany({
      where: { branchId, sessionId: session.id, classArmId, status: "ACTIVE", student: LIVE_PUPIL },
      select: { id: true, studentId: true, student: { select: { firstName: true, lastName: true } } },
    });
    const byStudent = new Map(enrolments.map((e) => [e.studentId, e]));
    for (const { studentId, subjectId } of [...input.add, ...input.remove]) {
      if (!byStudent.has(studentId)) throw new ConflictError("One of those pupils is not in this class this session.");
      if (!optional.has(subjectId)) throw new ConflictError("One of those subjects is not optional for this class.");
    }
    if (input.remove.length > 0) {
      const held = await tx.result.findFirst({
        where: {
          branchId,
          status: { in: [...UNPUBLISHED] },
          period: { sessionId: session.id },
          OR: input.remove.map((r) => ({ studentId: r.studentId, subjectId: r.subjectId })),
        },
        select: { studentId: true, status: true, subject: { select: { name: true } } },
      });
      if (held) {
        const pupil = byStudent.get(held.studentId)!.student;
        const way =
          held.status === "DRAFT"
            ? "Clear it on the mark sheet first (whoever enters that subject, or an administrator)."
            : "An administrator sends it back, then it can be cleared on the mark sheet.";
        throw new ConflictError(
          `${pupil.firstName} ${pupil.lastName} has a ${held.subject.name} mark that is not published yet, so it can't be taken off. ${way}`,
        );
      }
    }
    const removed = input.remove.length
      ? (
          await tx.enrollmentOptionalSubject.deleteMany({
            where: { branchId, OR: input.remove.map((r) => ({ enrollmentId: byStudent.get(r.studentId)!.id, subjectId: r.subjectId })) },
          })
        ).count
      : 0;
    const added = input.add.length
      ? (
          await tx.enrollmentOptionalSubject.createMany({
            data: input.add.map((a) => ({
              branchId,
              enrollmentId: byStudent.get(a.studentId)!.id,
              subjectId: a.subjectId,
              byUserId: actorUserId,
            })),
            skipDuplicates: true,
          })
        ).count
      : 0;
    if (added + removed > 0)
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: "OPTIONAL_SUBJECTS_CHANGED",
          targetType: "ClassArm",
          targetId: classArmId,
          afterValue: { sessionId: session.id, add: input.add, remove: input.remove },
        },
      });
    return { added, removed };
  });
}

/// A class's subjects with whether each is optional and how many pupils chose it this session. `null`: no such class.
export async function classSubjects(branchId: string, classGroupId: string) {
  const group = await prisma.classGroup.findFirst({
    where: { id: classGroupId, branchId, archivedAt: null },
    select: { arms: { where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, isDefault: true } } },
  });
  if (!group) return null;
  const session = await activeSession(branchId, prisma);
  const offerings = await prisma.subjectOffering.findMany({
    where: { branchId, classGroupId, subject: { archivedAt: null } },
    orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }],
    select: { isOptional: true, subject: { select: { id: true, name: true } }, _count: { select: { categories: true } } },
  });
  const chosen = session
    ? await prisma.enrollmentOptionalSubject.findMany({
        where: { branchId, enrollment: { sessionId: session.id, classArmId: { in: group.arms.map((a) => a.id) } } },
        select: { subjectId: true },
      })
    : [];
  return {
    session: session?.label ?? null,
    arms: group.arms,
    subjects: offerings.map((o) => ({
      id: o.subject.id,
      name: o.subject.name,
      optional: o.isOptional,
      /// True when who studies it, and whether it is optional, is set per category (task 0162): this switch does not apply.
      byCategory: o._count.categories > 0,
      chosen: chosen.filter((c) => c.subjectId === o.subject.id).length,
    })),
  };
}

export const optionalInput = z.strictObject({
  optional: z.boolean(),
  /// When it becomes optional: tick every pupil, or only the pupils who already have marks (who are ticked either way).
  startWith: z.enum(["everyone", "marked"]).default("everyone"),
});

/// Marks a subject of a class required or optional (every arm of the class). Becoming optional only ever ADDS choices. `null`: the class does not study it.
export async function setSubjectOptional(
  actorUserId: string,
  branchId: string,
  classGroupId: string,
  subjectId: string,
  input: z.infer<typeof optionalInput>,
) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`optional:${classGroupId}:${subjectId}`}::text))`;
    const offering = await tx.subjectOffering.findFirst({
      where: { branchId, classGroupId, subjectId, classGroup: { archivedAt: null }, subject: { archivedAt: null } },
      select: { id: true, isOptional: true, subject: { select: { name: true } }, _count: { select: { categories: true } } },
    });
    if (!offering) return null;
    if (offering._count.categories > 0)
      throw new ConflictError(
        `${offering.subject.name} is set by category for this class. Change it under the class's Subjects by category.`,
      );
    await tx.subjectOffering.update({ where: { id: offering.id }, data: { isOptional: input.optional } });
    let added = 0;
    const session = input.optional ? await activeSession(branchId, tx) : null;
    if (session) {
      const enrolments = await tx.studentEnrollment.findMany({
        where: { branchId, sessionId: session.id, status: "ACTIVE", classArm: { classGroupId }, student: NOT_DRAFT },
        select: { id: true, studentId: true },
      });
      const marked = new Set(
        (
          await tx.result.findMany({
            where: { branchId, subjectId, period: { sessionId: session.id }, studentId: { in: enrolments.map((e) => e.studentId) } },
            select: { studentId: true },
          })
        ).map((r) => r.studentId),
      );
      const ticked = enrolments.filter((e) => input.startWith === "everyone" || marked.has(e.studentId));
      added = (
        await tx.enrollmentOptionalSubject.createMany({
          data: ticked.map((e) => ({ branchId, enrollmentId: e.id, subjectId, byUserId: actorUserId })),
          skipDuplicates: true,
        })
      ).count;
    }
    if (offering.isOptional !== input.optional || added > 0)
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: "SUBJECT_OPTIONAL_SET",
          targetType: "SubjectOffering",
          targetId: offering.id,
          beforeValue: { optional: offering.isOptional },
          afterValue: { optional: input.optional, ...(input.optional ? { startWith: input.startWith, added } : {}) },
        },
      });
    return { optional: input.optional, added };
  });
}
