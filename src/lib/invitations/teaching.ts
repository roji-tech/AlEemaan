import { Role, type Prisma } from "@prisma/client";
import { liveArms, pairKey, pairProblems, PAIR_PROBLEM_TEXT, type Pair } from "@/lib/academics/assignment-rules";
import { LIVE_STAFF } from "@/lib/drafts/live";
import type { TeachingPreset } from "./teaching-rules";

// The classes and subjects an invitation presets for a teacher (task 0172): checked when the invitation is made, applied when it is accepted. The shape and its limits are in
// `teaching-rules.ts`; this file asks the database.

/// A class may have at most this many class teachers (the same number `classTeachersInput` allows), the one who signs the report cards included.
const MAX_CLASS_TEACHERS = 10;

/// Thrown inside the transaction that would write the invitation, so nothing is written; the route answers 400 with the sentence. Only a request that carries a preset can raise it.
export class PresetRefused extends Error {
  constructor(readonly sentence: string) {
    super(sentence);
  }
}

/// Refuses (throws `PresetRefused`) a preset the database cannot honour for this invitation: any role but teaching staff, a class that is not a live class of the branch, a subject that is not a live subject of
/// the branch or that the class does not study. The caller has already proved the authority over the branch.
export async function assertPreset(
  tx: Prisma.TransactionClient,
  input: { role: Role; branchId: string },
  preset: TeachingPreset,
): Promise<void> {
  if (input.role !== Role.TEACHING_STAFF) throw new PresetRefused("Classes and subjects can be preset for teaching staff only.");
  const armIds = preset.arms.map((a) => a.classArmId);
  if ((await liveArms(tx, input.branchId, armIds)).size !== armIds.length)
    throw new PresetRefused("Some of those classes do not exist in this branch (or are archived).");
  const pairs: Pair[] = preset.arms.flatMap((a) => a.subjectIds.map((subjectId) => ({ classArmId: a.classArmId, subjectId })));
  const problems = await pairProblems(tx, input.branchId, pairs);
  for (const pair of pairs) {
    const problem = problems.get(pairKey(pair));
    if (problem) throw new PresetRefused(PAIR_PROBLEM_TEXT[problem]);
  }
}

/// What applying a preset did, for the acceptance's audit entry: nothing is lost silently, and a skipped line says why.
export type TeachingOutcome = {
  assignments: number;
  classTeacherOf: number;
  otherClassTeacherOf: number;
  skipped: { classArmId: string; subjectId?: string; why: string }[];
};

/// Gives the person the preset's classes and subjects, in the accepting transaction. The person is the live staff record of the branch their account is on; without one nothing can be given and every line is skipped.
///   - subjects: each (class arm, subject) the person is not already assigned becomes an assignment, as "Assign" on the staff record makes it (and audits it the same way);
///   - class teacher: the person becomes the class teacher who SIGNS the report cards when the arm has none; otherwise they are added as one of the OTHER class teachers. An existing class teacher is never replaced.
/// A line that is no longer valid (the class or subject archived since, the class no longer studying the subject, a class already holding the most class teachers it may) is skipped, not failed: the
/// person is joining and must not be stopped by a stale line.
export async function applyTeachingPreset(
  tx: Prisma.TransactionClient,
  input: { userId: string; branchId: string; invitationId: string; preset: TeachingPreset },
): Promise<TeachingOutcome> {
  const { userId, branchId, invitationId, preset } = input;
  const outcome: TeachingOutcome = { assignments: 0, classTeacherOf: 0, otherClassTeacherOf: 0, skipped: [] };

  const record = await tx.staffRecord.findFirst({ where: { branchId, userId, ...LIVE_STAFF }, select: { id: true } });
  if (!record) {
    for (const arm of preset.arms) {
      if (arm.classTeacher) outcome.skipped.push({ classArmId: arm.classArmId, why: "no staff record" });
      for (const subjectId of arm.subjectIds) outcome.skipped.push({ classArmId: arm.classArmId, subjectId, why: "no staff record" });
    }
    return outcome;
  }

  // Subjects: one check for all of them, then the missing assignments in one statement (the duplicates are skipped by the unique key), each audited.
  const pairs: Pair[] = preset.arms.flatMap((a) => a.subjectIds.map((subjectId) => ({ classArmId: a.classArmId, subjectId })));
  const problems = await pairProblems(tx, branchId, pairs);
  const valid: Pair[] = [];
  for (const pair of pairs) {
    const problem = problems.get(pairKey(pair));
    if (problem) outcome.skipped.push({ ...pair, why: PAIR_PROBLEM_TEXT[problem] });
    else valid.push(pair);
  }
  if (valid.length > 0) {
    const created = await tx.staffSubjectAssignment.createManyAndReturn({
      data: valid.map((pair) => ({ branchId, staffRecordId: record.id, ...pair })),
      skipDuplicates: true,
      select: { id: true, subjectId: true, classArmId: true },
    });
    outcome.assignments = created.length;
    if (created.length > 0) {
      await tx.auditLog.createMany({
        data: created.map((row) => ({
          actorUserId: userId,
          action: "STAFF_ASSIGNED",
          targetType: "StaffSubjectAssignment",
          targetId: row.id,
          afterValue: { staffRecordId: record.id, subjectId: row.subjectId, classArmId: row.classArmId, byInvitation: invitationId },
        })),
      });
    }
  }

  // Class teacher: the arms in a fixed order, each locked while it is read and changed (as an administrator's change locks it), so two accepts and an administrator never interleave.
  const wanted = preset.arms.filter((a) => a.classTeacher).map((a) => a.classArmId);
  const live = await liveArms(tx, branchId, wanted);
  for (const classArmId of [...wanted].sort()) {
    if (!live.has(classArmId)) {
      outcome.skipped.push({ classArmId, why: "the class no longer exists or is archived" });
      continue;
    }
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "ClassArm" WHERE "id" = ${classArmId} AND "branchId" = ${branchId} AND "archivedAt" IS NULL FOR UPDATE`;
    if (locked.length === 0) {
      outcome.skipped.push({ classArmId, why: "the class no longer exists or is archived" });
      continue;
    }
    const arm = await tx.classArm.findUniqueOrThrow({
      where: { id: classArmId },
      select: { classTeacherId: true, coTeachers: { select: { staffRecordId: true } } },
    });
    const others = arm.coTeachers.map((c) => c.staffRecordId);
    if (arm.classTeacherId === record.id || others.includes(record.id)) continue; // already one of them
    if (arm.classTeacherId === null) {
      await tx.classArm.update({ where: { id: classArmId }, data: { classTeacherId: record.id } });
      outcome.classTeacherOf += 1;
    } else if (1 + others.length >= MAX_CLASS_TEACHERS) {
      outcome.skipped.push({ classArmId, why: `the class already has ${MAX_CLASS_TEACHERS} class teachers` });
      continue;
    } else {
      await tx.classArmCoTeacher.create({ data: { branchId, classArmId, staffRecordId: record.id } });
      outcome.otherClassTeacherOf += 1;
    }
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action: "CLASS_TEACHERS_SET",
        targetType: "ClassArm",
        targetId: classArmId,
        beforeValue: { signer: arm.classTeacherId, others },
        afterValue: {
          signer: arm.classTeacherId ?? record.id,
          others: arm.classTeacherId === null ? others : [...others, record.id],
          byInvitation: invitationId,
        },
      },
    });
  }
  return outcome;
}
