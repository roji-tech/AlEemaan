import { Prisma, SettingScope, SettingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { optionalSubjectIds, takersOf } from "@/lib/academics/optional-subjects";
import { NOT_DRAFT } from "@/lib/drafts/live";

// "Not offered" on report cards (task 0148). When an optional subject's results are first published for an arm and term, a line is recorded for each pupil of the arm who does not take
// it, in the same transaction, so a card keeps saying what was true then whatever is chosen later. The lines go when nothing of the subject stays published for that arm and term (which
// is how a wrong line is corrected). They are printed only while the branch asks for it (off unless turned on), and never beside a mark. The portal has its own switch of the same kind
// (task 0159): whether it names the subjects a pupil does not take, whose coursework it never shows.

const KEY = "report.showNotOffered";
const PORTAL_KEY = "portal.showNotOffered";
const PUBLISHED = ["PUBLISHED", "LOCKED"] as const;
type Tx = Prisma.TransactionClient;

async function isOn(branchId: string, key: string): Promise<boolean> {
  const row = await prisma.settingValue.findUnique({
    where: { scope_branchId_key: { scope: SettingScope.BRANCH, branchId, key } },
    select: { value: true },
  });
  return row?.value === true;
}

async function turn(branchId: string, key: string, value: boolean, actorUserId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const where = { scope_branchId_key: { scope: SettingScope.BRANCH, branchId, key } };
    const before = (await tx.settingValue.findUnique({ where, select: { value: true } }))?.value === true;
    if (before === value) return value;
    await tx.settingValue.upsert({
      where,
      create: { scope: SettingScope.BRANCH, branchId, key, value, status: SettingStatus.APPROVED },
      update: { value, status: SettingStatus.APPROVED },
    });
    await tx.settingAudit.create({
      data: {
        settingKey: key,
        scope: SettingScope.BRANCH,
        branchId,
        actorUserId,
        oldValue: before,
        newValue: value,
        action: "CHANGED",
      },
    });
    return value;
  });
}

export const showsNotOffered = (branchId: string) => isOn(branchId, KEY);
export const setShowsNotOffered = (branchId: string, value: boolean, actorUserId: string) => turn(branchId, KEY, value, actorUserId);
export const portalShowsNotOffered = (branchId: string) => isOn(branchId, PORTAL_KEY);
export const setPortalShowsNotOffered = (branchId: string, value: boolean, actorUserId: string) =>
  turn(branchId, PORTAL_KEY, value, actorUserId);

type Group = { classArmId: string; periodId: string; subjectId: string };
const groupsOf = (results: readonly Group[]) => [
  ...new Map(results.map((r) => [`${r.classArmId}|${r.periodId}|${r.subjectId}`, r])).values(),
];

/// Run inside the publish transaction, after the rows have moved. `publishing` are the results just published.
export async function recordNotOffered(tx: Tx, branchId: string, publishing: readonly (Group & { id: string })[]) {
  const ids = publishing.map((r) => r.id);
  for (const { classArmId, periodId, subjectId } of groupsOf(publishing)) {
    const where = { branchId, classArmId, periodId, subjectId };
    // Only the first publish records: a later one must not add lines for what was chosen since.
    if ((await tx.result.count({ where: { ...where, status: { in: [...PUBLISHED] }, id: { notIn: ids } } })) > 0) continue;
    const [arm, period] = await Promise.all([
      tx.classArm.findUnique({ where: { id: classArmId }, select: { classGroupId: true } }),
      tx.academicPeriod.findUnique({ where: { id: periodId }, select: { sessionId: true } }),
    ]);
    if (!arm || !period || !(await optionalSubjectIds(branchId, arm.classGroupId, tx)).has(subjectId)) continue;
    const takers = (await takersOf(branchId, period.sessionId, classArmId, [subjectId], tx)).get(subjectId)!;
    const marked = new Set((await tx.result.findMany({ where, select: { studentId: true } })).map((r) => r.studentId));
    const pupils = await tx.studentEnrollment.findMany({
      where: { branchId, sessionId: period.sessionId, classArmId, status: { not: "WITHDRAWN" }, student: NOT_DRAFT },
      select: { studentId: true },
    });
    await tx.reportNotOffered.createMany({
      data: pupils
        .filter((p) => !takers.has(p.studentId) && !marked.has(p.studentId))
        .map((p) => ({ branchId, studentId: p.studentId, periodId, subjectId, classArmId })),
      skipDuplicates: true,
    });
  }
}

/// Run inside the unlock transaction, after the rows have moved.
export async function forgetNotOffered(tx: Tx, branchId: string, unlocking: readonly Group[]) {
  for (const { classArmId, periodId, subjectId } of groupsOf(unlocking)) {
    const where = { branchId, classArmId, periodId, subjectId };
    if ((await tx.result.count({ where: { ...where, status: { in: [...PUBLISHED] } } })) === 0)
      await tx.reportNotOffered.deleteMany({ where });
  }
}

export type NotOfferedLine = { subjectId: string; name: string; arabicText: string | null };

/// The "Not offered" lines of one pupil's card for a term, in the class's subject order: what was recorded at publish; for a preview, what today's choices would give for the subjects
/// that have marks in the arm that term. None while the branch does not print them.
export async function notOfferedLines(
  branchId: string,
  studentId: string,
  period: { id: string; sessionId: string },
  preview: boolean,
): Promise<NotOfferedLine[]> {
  if (!(await showsNotOffered(branchId))) return [];
  const enrolment = await prisma.studentEnrollment.findFirst({
    where: { branchId, studentId, sessionId: period.sessionId },
    select: { classArmId: true, classArm: { select: { classGroupId: true } } },
  });
  let subjectIds: string[];
  if (preview) {
    const classArmId = enrolment?.classArmId;
    if (!classArmId || !enrolment.classArm) return [];
    const optional = [...(await optionalSubjectIds(branchId, enrolment.classArm.classGroupId))];
    const takers = await takersOf(branchId, period.sessionId, classArmId, optional);
    const marked = await prisma.result.findMany({
      where: { branchId, periodId: period.id, classArmId, subjectId: { in: optional } },
      distinct: ["subjectId"],
      select: { subjectId: true },
    });
    subjectIds = marked.map((r) => r.subjectId).filter((id) => !takers.get(id)!.has(studentId));
  } else {
    subjectIds = (
      await prisma.reportNotOffered.findMany({ where: { branchId, studentId, periodId: period.id }, select: { subjectId: true } })
    ).map((r) => r.subjectId);
  }
  if (subjectIds.length === 0) return [];
  // A mark, of any status, always shows instead of the line.
  const own = new Set(
    (await prisma.result.findMany({ where: { branchId, studentId, periodId: period.id }, select: { subjectId: true } })).map(
      (r) => r.subjectId,
    ),
  );
  const wanted = subjectIds.filter((id) => !own.has(id));
  const [subjects, offerings] = await Promise.all([
    prisma.subject.findMany({
      where: { branchId, id: { in: wanted } },
      select: { id: true, name: true, arabicText: true, catalog: { select: { arabicText: true } } },
    }),
    enrolment?.classArm
      ? prisma.subjectOffering.findMany({
          where: { branchId, classGroupId: enrolment.classArm.classGroupId },
          select: { subjectId: true, sortOrder: true },
        })
      : Promise.resolve([]),
  ]);
  const place = new Map(offerings.map((o) => [o.subjectId, o.sortOrder ?? Number.MAX_SAFE_INTEGER]));
  return subjects
    .sort(
      (a, b) => (place.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (place.get(b.id) ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name),
    )
    .map((s) => ({ subjectId: s.id, name: s.name, arabicText: s.arabicText ?? s.catalog?.arabicText ?? null }));
}
