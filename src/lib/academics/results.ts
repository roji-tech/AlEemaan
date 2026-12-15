import { clearedIds } from "@/lib/finance/clearance";
import { classLabel } from "@/lib/academics/class-label";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { DomainError } from "@/lib/academics/sessions";
import { ConflictError } from "@/lib/academics/structure";
import { lockScale, lockScheme } from "@/lib/academics/assessment";
import { gradeFor, toHundredths } from "@/lib/academics/scoring";
import { marksSetupFor } from "@/lib/academics/marks-setup";
import { materialise, schemeKey, sheetSubjectScheme } from "@/lib/academics/subject-schemes";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { snapshotOf, type DraftSnapshot } from "@/lib/academics/draft-snapshot";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { isClassTeacherOf, teachingArms } from "@/lib/academics/teaching";
import { takersOf } from "@/lib/academics/optional-subjects";
import { offeredTo, offeringRule } from "@/lib/academics/arm-subjects";
import { viewableArmIds } from "@/lib/students/visibility";

// Results, Slice P2a: ENTERING them. One row per student x subject x period; the arm, scheme and scale are snapshotted onto it, the first result locks the scheme
// and the scale, and every entry, edit and removal writes a ResultAudit row in the same transaction. The status machine beyond DRAFT is Slice P2b. The caller's
// authority over the BRANCH was checked by `withBranch` in the route (ADR 0015); what this module adds is the finer rule of the design: a teacher may enter results
// only for a subject and arm they are assigned to (or, when the branch allows it, any subject of the arm they are class teacher of - task 0139) (results only - who may take attendance is unchanged), an administrator for any.
// All arithmetic is in hundredths (`toHundredths`), so no float ever reaches the database.

const id = z.string().min(1);
const score = z.number({ error: "Give a number." });
export const sheetQuery = z.object({ periodId: id, classArmId: id, subjectId: id });
export const sheetInput = z.strictObject({
  periodId: id,
  classArmId: id,
  subjectId: id,
  entries: z
    .array(z.strictObject({ studentId: id, parts: z.record(z.string(), score), exam: score }))
    .max(300, "Save at most 300 students at a time."),
  /// Students whose DRAFT result for this subject and period is to be removed (a real delete; the history keeps the trail).
  removeStudentIds: z.array(id).max(300).optional(),
});
export type SheetInput = z.infer<typeof sheetInput>;

export const armBranchOf = async (classArmId: string) =>
  (await prisma.classArm.findUnique({ where: { id: classArmId }, select: { branchId: true } }))?.branchId ?? null;

const num = (v: { toString(): string }) => Number(v.toString());
const hundredths = (n: number) => Math.round(n * 100);
const dec = (h: number) => new Prisma.Decimal(h).div(100);

/// Whether this person may enter results for this subject and arm: an administrator of the branch always; anyone else needs a live staff record in the branch,
/// linked to their account, with an assignment for exactly this subject and arm - or, while the branch lets class teachers enter marks (task 0139, off by default), to be the
/// class teacher of the arm. That the class studies the subject is checked with the sheet (`loadContext`).
export async function mayEnterResults(
  userId: string,
  role: Role,
  branchId: string,
  subjectId: string,
  classArmId: string,
): Promise<boolean> {
  if (role === Role.ADMIN) return true;
  if (role !== Role.TEACHING_STAFF) return false;
  const assigned = await prisma.staffSubjectAssignment.findFirst({
    where: { branchId, subjectId, classArmId, staffRecord: { userId, branchId, archivedAt: null } },
    select: { id: true },
  });
  if (assigned !== null) return true;
  return (await staffPermissionsOf(branchId)).classTeacherEnterMarks && (await isClassTeacherOf(userId, branchId, classArmId));
}

type Context = Awaited<ReturnType<typeof loadContext>>;
/// Everything a sheet needs, checked to be one branch's live, consistent set; refuses (409) with the reason in the person's words otherwise.
async function loadContext(branchId: string, periodId: string, classArmId: string, subjectId: string) {
  const [period, arm, subject] = await Promise.all([
    prisma.academicPeriod.findFirst({
      where: { id: periodId, branchId },
      include: { session: { select: { id: true, status: true, label: true } } },
    }),
    prisma.classArm.findFirst({
      where: { id: classArmId, branchId },
      include: { classGroup: { select: { id: true, name: true, archivedAt: true } } },
    }),
    prisma.subject.findFirst({ where: { id: subjectId, branchId } }),
  ]);
  if (!period || !arm || !subject) throw new ConflictError("That term, class arm or subject does not exist in this branch.");
  if (period.archivedAt || period.session.status !== "ACTIVE")
    throw new ConflictError("Results can be entered only in a term of the active session.");
  if (arm.archivedAt || arm.classGroup.archivedAt) throw new ConflictError("That class arm is archived.");
  if (subject.archivedAt) throw new ConflictError("That subject is archived.");
  const offered = await prisma.subjectOffering.findFirst({
    where: { classGroupId: arm.classGroupId, subjectId },
    select: offeringRule,
  });
  if (!offered) throw new ConflictError("That class does not study this subject.");
  // Task 0162: the class may study it for other categories of arm only.
  const here = offeredTo(offered, arm.categoryId);
  if (!here) throw new ConflictError("That class arm does not study this subject.");
  // The marks structure (task 0116, docs/tasks/0116 D7): see `marksSetupFor` for the class's. A teacher's own scheme for the subject beats it (`sheetSubjectScheme`, task 0139).
  const [{ scheme: usual, scale }, own] = await Promise.all([
    marksSetupFor(branchId, arm.classGroupId),
    sheetSubjectScheme(branchId, periodId, classArmId, subjectId),
  ]);
  const scheme = own.use
    ? {
        id: schemeKey(own.use),
        name: own.use.name,
        totalMax: own.use.totalMax,
        examMax: own.use.examMax,
        components: own.use.components,
      }
    : usual;
  if (!scheme)
    throw new ConflictError(
      'Set up an assessment scheme for this branch first (Academics, Assessment and grading). The school-wide scheme is not used automatically: use "Use the school-wide scheme" there to copy it into this branch.',
    );
  if (!scale) throw new ConflictError("Set up a default grade scale for this branch first (Academics, Assessment and grading).");
  // An optional subject (task 0148): the pupils of the arm who chose it; `null` when the subject is required, so everyone takes it.
  const takers = here.optional ? (await takersOf(branchId, period.session.id, classArmId, [subjectId])).get(subjectId)! : null;
  return { period, arm, subject, scheme, scale, own, takers };
}

export const rosterOf = (branchId: string, sessionId: string, classArmId: string) =>
  prisma.studentEnrollment.findMany({
    where: { branchId, sessionId, classArmId, status: "ACTIVE", student: LIVE_PUPIL },
    select: { student: { select: { id: true, firstName: true, middleName: true, lastName: true, admissionNo: true } } },
    orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }, { student: { id: "asc" } }],
  });

type StoredPart = { name: string; max: number; score: number };
/// Compares parts by value: the database returns JSON with its keys in its own order, so comparing the text would call an unchanged sheet changed.
const sameParts = (a: StoredPart[], b: StoredPart[]) =>
  a.length === b.length &&
  a.every((p, i) => p.name === b[i].name && hundredths(p.score) === hundredths(b[i].score) && hundredths(p.max) === hundredths(b[i].max));

/// The names of the people who entered these, as the staff of the branch know them: the staff record linked to the account, else the account's own name.
export async function enteredByNames(branchId: string, userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const [records, users] = await Promise.all([
    prisma.staffRecord.findMany({
      where: { branchId, userId: { in: userIds } },
      select: { userId: true, title: true, firstName: true, lastName: true },
    }),
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
  ]);
  const named = new Map(records.map((r) => [r.userId!, [r.title, r.firstName, r.lastName].filter(Boolean).join(" ")]));
  for (const u of users) if (!named.has(u.id) && u.name) named.set(u.id, u.name);
  return named;
}

/// The sheet: the arm's students for the term, the scheme's parts, and what has been entered so far. For each draft it says whether `viewer` may submit it (their own, or any for an
/// administrator - the rule `transitionResults` applies) and, when someone else entered it, who (task 0150): several teachers can share a sheet.
export async function getSheet(branchId: string, q: z.infer<typeof sheetQuery>, viewer: { userId: string; role: Role }) {
  const ctx = await loadContext(branchId, q.periodId, q.classArmId, q.subjectId);
  const roster = await rosterOf(branchId, ctx.period.sessionId, q.classArmId);
  const results = await prisma.result.findMany({
    where: { branchId, periodId: q.periodId, subjectId: q.subjectId, classArmId: q.classArmId },
  });
  const byStudent = new Map(results.map((r) => [r.studentId, r]));
  const others = [
    ...new Set(results.flatMap((r) => (r.status === "DRAFT" && r.enteredByUserId !== viewer.userId ? [r.enteredByUserId] : []))),
  ];
  const names = await enteredByNames(branchId, others);
  // An optional subject lists the pupils who chose it, and anyone who has a mark in it, so no mark is ever hidden.
  const listed = ctx.takers ? roster.filter(({ student }) => ctx.takers!.has(student.id) || byStudent.has(student.id)) : roster;
  return {
    /// `null` for a required subject.
    optional: ctx.takers ? { notTaking: roster.length - listed.length, armSize: roster.length } : null,
    period: { id: ctx.period.id, label: ctx.period.label, session: ctx.period.session.label },
    classArm: { id: ctx.arm.id, name: ctx.arm.name, classGroupName: ctx.arm.classGroup.name },
    subject: { id: ctx.subject.id, name: ctx.subject.name },
    scheme: {
      id: ctx.scheme.id,
      name: ctx.scheme.name,
      totalMax: num(ctx.scheme.totalMax),
      examMax: num(ctx.scheme.examMax),
      components: ctx.scheme.components.map((c) => ({ name: c.name, max: num(c.maxScore) })),
      /// The teacher's own scheme for this subject, not the class's; `pending`: waiting for approval, so marks under it cannot be published yet.
      own: ctx.own.use !== null,
      pending: ctx.own.use?.pending ?? false,
      /// A scheme written for this subject that does not apply to this sheet, because it already has marks under another.
      heldBack: ctx.own.held?.name ?? null,
    },
    scale: {
      id: ctx.scale.id,
      bands: ctx.scale.bands.map((b) => ({ min: num(b.minScore), max: num(b.maxScore), letter: b.letter, remark: b.remark })),
    },
    students: listed.map(({ student }) => {
      const r = byStudent.get(student.id);
      return {
        id: student.id,
        name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(" "),
        admissionNo: student.admissionNo,
        result: r
          ? {
              id: r.id,
              status: r.status,
              parts: (r.componentScores as StoredPart[]).map((p) => ({ name: p.name, score: p.score })),
              exam: num(r.examScore),
              total: num(r.total),
              gradeLetter: r.gradeLetter,
              gradeRemark: r.gradeRemark,
              submittable: r.status === "DRAFT" && (viewer.role === Role.ADMIN || r.enteredByUserId === viewer.userId),
              enteredBy:
                r.status === "DRAFT" && r.enteredByUserId !== viewer.userId ? (names.get(r.enteredByUserId) ?? "another person") : null,
            }
          : null,
      };
    }),
  };
}

/// Works out one student's numbers from the scheme and scale, or says what is wrong in words for the teacher.
function compute(ctx: Context, studentName: string, parts: Record<string, number>, exam: number) {
  const { scheme, scale } = ctx;
  const names = scheme.components.map((c) => c.name);
  const given = Object.keys(parts);
  const extra = given.filter((k) => !names.includes(k));
  if (extra.length) throw new DomainError(`${studentName}: "${extra[0]}" is not a part of this assessment scheme.`);
  const stored: StoredPart[] = [];
  let caH = 0;
  for (const c of scheme.components) {
    if (!(c.name in parts)) throw new DomainError(`${studentName}: enter a mark for ${c.name}.`);
    const maxH = toHundredths(num(c.maxScore))!;
    const h = toHundredths(parts[c.name]);
    if (h === null) throw new DomainError(`${studentName}: ${c.name} must be a number with at most two decimal places.`);
    if (h < 0 || h > maxH) throw new DomainError(`${studentName}: ${c.name} must be between 0 and ${maxH / 100}.`);
    caH += h;
    stored.push({ name: c.name, max: maxH / 100, score: h / 100 });
  }
  const examMaxH = toHundredths(num(scheme.examMax))!;
  const examH = toHundredths(exam);
  if (examH === null) throw new DomainError(`${studentName}: the exam mark must be a number with at most two decimal places.`);
  if (examH < 0 || examH > examMaxH) throw new DomainError(`${studentName}: the exam mark must be between 0 and ${examMaxH / 100}.`);
  const totalH = caH + examH;
  const maxH = toHundredths(num(scheme.totalMax))!;
  // The grade is looked up on the percentage, so a scheme out of something other than 100 still grades on the scale's 0-100.
  const percent = Math.round((totalH * 10000) / maxH) / 100;
  const band = gradeFor(
    scale.bands.map((b) => ({ min: num(b.minScore), max: num(b.maxScore), letter: b.letter, remark: b.remark })),
    percent,
  );
  if (!band) throw new DomainError(`${studentName}: no grade band covers ${percent}%. Check the grade scale.`);
  return { stored, caH, examH, examMaxH, totalH, maxH, letter: band.letter, remark: band.remark };
}

/// Saves a sheet: enters or edits DRAFT results and removes drafts, all or nothing. A student who already has a result past DRAFT is refused (409) - to correct
/// it, an administrator sends it back (Slice P2b). The first result locks the scheme and the scale it used.
/// Task 0169: the snapshot of one save, in the general audit log, keyed by the result audit row it belongs to (no new table).
async function keepSnapshot(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  resultAuditId: string,
  after: DraftSnapshot,
  before: DraftSnapshot | null,
) {
  await tx.auditLog.create({
    data: {
      actorUserId,
      action: "RESULT_SNAPSHOT",
      targetType: "ResultAudit",
      targetId: resultAuditId,
      afterValue: after as unknown as Prisma.InputJsonValue,
      ...(before ? { beforeValue: before as unknown as Prisma.InputJsonValue } : {}),
    },
  });
}

export async function saveSheet(actorUserId: string, branchId: string, input: SheetInput) {
  const ctx = await loadContext(branchId, input.periodId, input.classArmId, input.subjectId);
  const roster = await rosterOf(branchId, ctx.period.sessionId, input.classArmId);
  const names = new Map(roster.map(({ student }) => [student.id, [student.firstName, student.lastName].join(" ")]));
  const seen = new Set<string>();
  for (const e of input.entries) {
    if (!names.has(e.studentId)) throw new ConflictError("A student on this sheet is not enrolled in this arm for this term.");
    if (seen.has(e.studentId)) throw new DomainError(`${names.get(e.studentId)} appears twice on this sheet.`);
    seen.add(e.studentId);
  }
  const removals = [...new Set(input.removeStudentIds ?? [])];
  if (removals.some((s) => seen.has(s))) throw new DomainError("A student cannot be both saved and removed in one go.");
  // Validate everything BEFORE writing anything, so a bad row refuses the whole sheet with its own sentence.
  const computed = input.entries.map((e) => ({ e, c: compute(ctx, names.get(e.studentId)!, e.parts, e.exam) }));

  return prisma.$transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    let removed = 0;
    // A scheme still waiting for approval gets its row with the first mark saved under it.
    const schemeId = ctx.own.use && computed.length > 0 ? await materialise(tx, branchId, ctx.own.use) : ctx.scheme.id;
    const existing = new Map(
      (
        await tx.result.findMany({
          where: { branchId, periodId: input.periodId, subjectId: input.subjectId, studentId: { in: [...seen, ...removals] } },
        })
      ).map((r) => [r.studentId, r]),
    );
    // A new mark in an optional subject is only for a pupil who takes it (task 0148); a mark already there may still be corrected.
    if (ctx.takers) {
      const stray = input.entries.find((e) => !ctx.takers!.has(e.studentId) && !existing.has(e.studentId));
      if (stray)
        throw new ConflictError(
          `${names.get(stray.studentId)} does not take ${ctx.subject.name}. Choose them for it first (their class teacher or an administrator can).`,
        );
    }
    for (const studentId of removals) {
      const row = existing.get(studentId);
      if (!row) continue;
      if (row.status !== "DRAFT")
        throw new ConflictError(`${names.get(studentId) ?? "A student"}'s result has been submitted and cannot be removed.`);
      await tx.resultAudit.create({
        data: { branchId, resultId: row.id, actorUserId, action: "REMOVED", fromStatus: row.status, fromTotal: row.total, reason: null },
      });
      await tx.result.delete({ where: { id: row.id } });
      removed++;
    }
    for (const { e, c } of computed) {
      const row = existing.get(e.studentId);
      const content = {
        classArmId: input.classArmId,
        schemeId,
        scaleId: ctx.scale.id,
        componentScores: c.stored as unknown as Prisma.InputJsonValue,
        examScore: dec(c.examH),
        examMax: dec(c.examMaxH),
        caTotal: dec(c.caH),
        total: dec(c.totalH),
        maxScore: dec(c.maxH),
        gradeLetter: c.letter,
        gradeRemark: c.remark,
      };
      if (row) {
        if (row.status !== "DRAFT")
          throw new ConflictError(
            `${names.get(e.studentId)}'s result has been submitted; ask an administrator to send it back before changing it.`,
          );
        if (
          row.schemeId === schemeId &&
          hundredths(num(row.total)) === c.totalH &&
          sameParts(row.componentScores as StoredPart[], c.stored) &&
          hundredths(num(row.examScore)) === c.examH
        )
          continue;
        await tx.result.update({ where: { id: row.id }, data: content });
        const audit = await tx.resultAudit.create({
          data: {
            branchId,
            resultId: row.id,
            actorUserId,
            action: "EDITED",
            fromStatus: "DRAFT",
            toStatus: "DRAFT",
            fromTotal: row.total,
            toTotal: content.total,
          },
        });
        // Task 0169: what the mark was before this save and what it is now, kept with the audit row.
        await keepSnapshot(tx, actorUserId, audit.id, snapshotOf(content), snapshotOf(row));
        updated++;
      } else {
        const made = await tx.result.create({
          data: {
            branchId,
            studentId: e.studentId,
            subjectId: input.subjectId,
            periodId: input.periodId,
            enteredByUserId: actorUserId,
            ...content,
          },
        });
        const audit = await tx.resultAudit.create({
          data: { branchId, resultId: made.id, actorUserId, action: "ENTERED", toStatus: "DRAFT", toTotal: content.total },
        });
        await keepSnapshot(tx, actorUserId, audit.id, snapshotOf(content), null);
        created++;
      }
    }
    if (created + updated > 0) {
      await lockScheme(tx, schemeId);
      await lockScale(tx, ctx.scale.id);
    }
    return { created, updated, removed };
  });
}

export const optionsQuery = z.object({ branchId: id });

/// What the entry screen offers this person: the terms of the active session(s) and the (class arm, subject) pairs they may enter - every offered pair for an
/// administrator; for a teacher the assigned ones, plus every subject of the arms they are class teacher of while the branch allows it (task 0139). The same rule
/// `mayEnterResults` applies on every request; this only lists it. It also says what a teacher with nothing to enter needs to be told, and which arms they may read report cards for.
export async function entryOptions(userId: string, role: Role, branchId: string) {
  const periods = await prisma.academicPeriod.findMany({
    where: { branchId, archivedAt: null, session: { status: "ACTIVE" } },
    orderBy: [{ ordinal: "asc" }],
    select: { id: true, label: true, isCurrent: true, session: { select: { label: true } } },
  });
  type Pair = { classArmId: string; armName: string; subjectId: string; subjectName: string };
  const liveArms = { where: { archivedAt: null }, select: { id: true, name: true, categoryId: true } } as const;
  const offeringsOf = (classGroupIds?: string[]) =>
    prisma.subjectOffering.findMany({
      where: {
        branchId,
        subject: { archivedAt: null },
        classGroup: { archivedAt: null },
        ...(classGroupIds ? { classGroupId: { in: classGroupIds } } : {}),
      },
      select: {
        classGroupId: true,
        ...offeringRule,
        subject: { select: { id: true, name: true } },
        classGroup: { select: { name: true, sortOrder: true, arms: liveArms } },
      },
    });
  let pairs: Pair[] = [];
  let classTeacherOf: string[] = [];
  let classTeacherEnterMarks = false;
  let chooserArmIds: string[] = [];
  let remarkArmIds: string[] = [];
  let broadsheetArmIds: string[] = [];
  let bulkCardArmIds: string[] = [];
  if (role === Role.ADMIN) {
    pairs = (await offeringsOf()).flatMap((o) =>
      o.classGroup.arms
        .filter((a) => offeredTo(o, a.categoryId))
        .map((a) => ({
          classArmId: a.id,
          armName: classLabel(o.classGroup.name, a),
          subjectId: o.subject.id,
          subjectName: o.subject.name,
        })),
    );
  } else if (role === Role.TEACHING_STAFF) {
    const mine = await teachingArms(userId, [branchId]);
    pairs = mine.flatMap((arm) =>
      arm.subjects.map((s) => ({ classArmId: arm.armId, armName: arm.label, subjectId: s.id, subjectName: s.name })),
    );
    const own = mine.filter((arm) => arm.isClassTeacher);
    classTeacherOf = own.map((arm) => arm.label);
    const permissions = await staffPermissionsOf(branchId);
    classTeacherEnterMarks = permissions.classTeacherEnterMarks;
    chooserArmIds = permissions.classTeacherChooseSubjects ? own.map((arm) => arm.armId) : [];
    remarkArmIds = permissions.classTeacherWriteRemarks ? own.map((arm) => arm.armId) : [];
    broadsheetArmIds = permissions.classTeacherViewBroadsheet ? own.map((arm) => arm.armId) : [];
    bulkCardArmIds = permissions.classTeacherBulkDownloadCards ? own.map((arm) => arm.armId) : [];
    if (classTeacherEnterMarks && own.length > 0) {
      const offerings = await offeringsOf(own.map((arm) => arm.classGroupId));
      const known = new Set(pairs.map((p) => `${p.classArmId}|${p.subjectId}`));
      for (const arm of own)
        for (const o of offerings.filter(
          (x) => x.classGroupId === arm.classGroupId && x.classGroup.arms.some((a) => a.id === arm.armId && offeredTo(x, a.categoryId)),
        ))
          if (!known.has(`${arm.armId}|${o.subject.id}`))
            pairs.push({ classArmId: arm.armId, armName: arm.label, subjectId: o.subject.id, subjectName: o.subject.name });
    }
  }
  pairs.sort((a, b) => a.armName.localeCompare(b.armName) || a.subjectName.localeCompare(b.subjectName));
  return {
    periods: periods.map((p) => ({ id: p.id, label: p.label, session: p.session.label, isCurrent: p.isCurrent })),
    pairs,
    classTeacherOf,
    classTeacherEnterMarks,
    /// The arms whose optional subjects a class teacher may choose pupils for (task 0148); an administrator may for any.
    chooserArmIds,
    /// The arms whose pupils' teacher's remark a class teacher may write; an administrator may write both on any.
    remarkArmIds,
    /// The arms whose combined result broadsheet a class teacher may open; an administrator may open any.
    broadsheetArmIds,
    /// The arms whose report cards a class teacher may bulk-download in one PDF; an administrator may for any.
    bulkCardArmIds,
    /// `null`: every arm of the branch.
    viewableArmIds: await viewableArmIds(userId, branchId, role),
  };
}

/// The students of an arm for a term (the report-card picker): enrolled in the arm in the term's session, active, not archived.
export async function armRoster(branchId: string, classArmId: string, periodId: string, withClearance = false) {
  const period = await prisma.academicPeriod.findFirst({ where: { id: periodId, branchId }, select: { sessionId: true } });
  if (!period) throw new ConflictError("That term does not exist in this branch.");
  const rows = await rosterOf(branchId, period.sessionId, classArmId);
  // Fee clearance (task 0191) is financial: only a caller who may see it asks for it, so a class teacher's roster carries no `cleared` at all.
  const cleared = withClearance
    ? await clearedIds(
        branchId,
        periodId,
        rows.map((r) => r.student.id),
      )
    : null;
  return rows.map(({ student }) => ({
    id: student.id,
    name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(" "),
    admissionNo: student.admissionNo,
    ...(cleared ? { cleared: cleared.has(student.id) } : {}),
  }));
}
