import { classTeacherSelect, classTeachersOf } from "@/lib/academics/teaching";
import { Prisma, SchemeScopeLevel, SettingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ConflictError } from "@/lib/academics/structure";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";

// A teacher's OWN scheme for a subject (slice P2e; wired into marking by task 0139): it beats the class's scheme for the arms that teacher marks the subject in. An approved one, or one
// waiting for approval - usable at once, but marks under it cannot be published until it is approved (`results-workflow` refuses). A rejected one, a draft and one its teacher has
// stopped using are never used. The ONE place that answers which of these applies; mark entry saves against it and the grading cards show it.
//
// A scheme waiting for approval has no `AssessmentScheme` row until the first mark is saved under it (`materialise`); the draft then points at the row (`approvedSchemeId`), which is
// how the publish guard finds it and how approval takes the same row over.

export type SubjectScheme = {
  teacherUserId: string;
  subjectId: string;
  pending: boolean;
  /// The draft it was written as; null for a scope made without one.
  draftId: string | null;
  /// Null while waiting for approval with nothing marked under it yet.
  schemeId: string | null;
  name: string;
  totalMax: Prisma.Decimal;
  examMax: Prisma.Decimal;
  components: { name: string; maxScore: Prisma.Decimal; sortOrder: number }[];
};

const withComponents = { components: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } } satisfies Prisma.AssessmentSchemeInclude;
type SchemeRow = Prisma.AssessmentSchemeGetPayload<{ include: typeof withComponents }>;
type DraftRow = Prisma.AssessmentSchemeDraftGetPayload<object>;

export const schemeKey = (s: SubjectScheme) => s.schemeId ?? `draft:${s.draftId}`;
const who = (teacherUserId: string, subjectId: string) => `${teacherUserId}|${subjectId}`;

const draftParts = (draft: DraftRow) =>
  (Array.isArray(draft.caParts) ? (draft.caParts as { name?: string; maxScore: number; sortOrder?: number }[]) : []).map((p, i) => ({
    name: p.name || `CA ${i + 1}`,
    maxScore: new Prisma.Decimal(p.maxScore),
    sortOrder: p.sortOrder ?? i + 1,
  }));

const fromRow = (row: SchemeRow, of: { teacherUserId: string; subjectId: string; pending: boolean; draftId: string | null }) => ({
  ...of,
  schemeId: row.id,
  name: row.name,
  totalMax: row.totalMax,
  examMax: row.examMax,
  components: row.components.map((c) => ({ name: c.name, maxScore: c.maxScore, sortOrder: c.sortOrder })),
});

/// A draft waiting for approval, as the scheme it would be; null when its row has been archived.
async function waiting(branchId: string, draft: DraftRow): Promise<SubjectScheme | null> {
  const of = { teacherUserId: draft.teacherUserId, subjectId: draft.subjectId, pending: true, draftId: draft.id };
  if (draft.approvedSchemeId) {
    const row = await prisma.assessmentScheme.findFirst({
      where: { id: draft.approvedSchemeId, branchId, archivedAt: null },
      include: withComponents,
    });
    return row ? fromRow(row, of) : null;
  }
  return { ...of, schemeId: null, name: draft.name, totalMax: draft.totalMax, examMax: draft.examMax, components: draftParts(draft) };
}

/// Each teacher's own scheme for each subject, as it stands: the newest approved one still in use, else the newest waiting for approval. Keyed `teacher|subject`.
export async function teacherSchemes(
  branchId: string,
  teacherUserIds: string[],
  subjectIds: string[],
): Promise<Map<string, SubjectScheme>> {
  const found = new Map<string, SubjectScheme>();
  if (teacherUserIds.length === 0 || subjectIds.length === 0) return found;
  const theirs = { branchId, teacherUserId: { in: teacherUserIds }, subjectId: { in: subjectIds } };
  const approved = await prisma.assessmentSchemeScope.findMany({
    where: { ...theirs, level: SchemeScopeLevel.TEACHER_SUBJECT, scheme: { archivedAt: null, branchId } },
    include: { scheme: { include: withComponents } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  for (const scope of approved) {
    const key = who(scope.teacherUserId!, scope.subjectId!);
    if (!found.has(key))
      found.set(
        key,
        fromRow(scope.scheme, { teacherUserId: scope.teacherUserId!, subjectId: scope.subjectId!, pending: false, draftId: null }),
      );
  }
  const drafts = await prisma.assessmentSchemeDraft.findMany({
    where: { ...theirs, status: SettingStatus.PENDING },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
  for (const draft of drafts) {
    const key = who(draft.teacherUserId, draft.subjectId);
    if (found.has(key)) continue;
    const scheme = await waiting(branchId, draft);
    if (scheme) found.set(key, scheme);
  }
  return found;
}

/// Is any teacher's own scheme in play in this branch at all? Spares the usual school the work of looking arm by arm.
export async function anyTeacherSchemes(branchId: string): Promise<boolean> {
  const [approved, pending] = await Promise.all([
    prisma.assessmentSchemeScope.count({ where: { branchId, level: SchemeScopeLevel.TEACHER_SUBJECT, scheme: { archivedAt: null } } }),
    prisma.assessmentSchemeDraft.count({ where: { branchId, status: SettingStatus.PENDING } }),
  ]);
  return approved + pending > 0;
}

/// Several markers of one subject in one arm: their scheme applies only when those who have one have the same one; two different schemes and none applies.
export function agreed(found: (SubjectScheme | undefined)[]): SubjectScheme | null {
  const theirs = found.filter((s): s is SubjectScheme => s !== undefined);
  return theirs.length > 0 && new Set(theirs.map(schemeKey)).size === 1 ? theirs[0] : null;
}

/// Whose own scheme may apply to a subject in an arm: its assigned teachers'; with none assigned, the class teacher's while class teachers enter marks.
async function markersOf(branchId: string, classArmId: string, subjectId: string): Promise<string[]> {
  const assigned = await prisma.staffSubjectAssignment.findMany({
    where: { branchId, classArmId, subjectId, staffRecord: { archivedAt: null } },
    select: { staffRecord: { select: { userId: true } } },
  });
  if (assigned.length > 0) return [...new Set(assigned.flatMap((a) => (a.staffRecord.userId ? [a.staffRecord.userId] : [])))];
  if (!(await staffPermissionsOf(branchId)).classTeacherEnterMarks) return [];
  const arm = await prisma.classArm.findFirst({ where: { id: classArmId, branchId }, select: classTeacherSelect });
  return arm ? classTeachersOf(arm).flatMap((t) => (t.userId ? [t.userId] : [])) : [];
}

/// Among schemes a sheet's marks were entered under, the teacher's own one that may still be used.
async function stillUsable(branchId: string, subjectId: string, schemeIds: string[]): Promise<SubjectScheme | null> {
  const scope = await prisma.assessmentSchemeScope.findFirst({
    where: {
      branchId,
      subjectId,
      level: SchemeScopeLevel.TEACHER_SUBJECT,
      schemeId: { in: schemeIds },
      scheme: { archivedAt: null },
    },
    include: { scheme: { include: withComponents } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (scope) return fromRow(scope.scheme, { teacherUserId: scope.teacherUserId ?? "", subjectId, pending: false, draftId: null });
  const draft = await prisma.assessmentSchemeDraft.findFirst({
    where: { branchId, subjectId, status: SettingStatus.PENDING, approvedSchemeId: { in: schemeIds } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
  return draft ? waiting(branchId, draft) : null;
}

/// Which teacher's scheme a mark sheet (term, arm, subject) is entered under. A sheet with marks KEEPS the scheme they were entered under, so one sheet is never marked two ways and
/// nothing already entered is worked out again: a subject scheme among them while it may still be used, otherwise the class's. Only an empty sheet takes up the markers' own scheme;
/// `held` names one that would apply were the sheet empty.
export async function sheetSubjectScheme(
  branchId: string,
  periodId: string,
  classArmId: string,
  subjectId: string,
): Promise<{ use: SubjectScheme | null; held: SubjectScheme | null }> {
  const [used, markers] = await Promise.all([
    prisma.result.findMany({
      where: { branchId, periodId, classArmId, subjectId },
      select: { schemeId: true },
      distinct: ["schemeId"],
    }),
    markersOf(branchId, classArmId, subjectId),
  ]);
  const own = agreed([...(await teacherSchemes(branchId, markers, [subjectId])).values()]);
  if (used.length === 0) return { use: own, held: null };
  const kept = await stillUsable(
    branchId,
    subjectId,
    used.map((u) => u.schemeId),
  );
  return { use: kept, held: kept ? null : own };
}

/// A name no live scheme of the branch has: the wanted one, else "name (2)", "name (3)" … (the database allows each name once).
export async function freeSchemeName(tx: Prisma.TransactionClient, branchId: string, wanted: string): Promise<string> {
  const taken = new Set(
    (
      await tx.assessmentScheme.findMany({
        where: { branchId, archivedAt: null, name: { startsWith: wanted } },
        select: { name: true },
      })
    ).map((s) => s.name),
  );
  if (!taken.has(wanted)) return wanted;
  let n = 2;
  while (taken.has(`${wanted} (${n})`)) n++;
  return `${wanted} (${n})`;
}

/// Gives a scheme waiting for approval its row, once, so marks can point at it. The draft is locked while this is done: two first saves make one row, and a decision taken meanwhile
/// is seen.
export async function materialise(tx: Prisma.TransactionClient, branchId: string, scheme: SubjectScheme): Promise<string> {
  if (scheme.schemeId) return scheme.schemeId;
  const changed = () => new ConflictError("That scheme has just changed. Open the sheet again.");
  await tx.$queryRaw`SELECT "id" FROM "AssessmentSchemeDraft" WHERE "id" = ${scheme.draftId} FOR UPDATE`;
  const draft = await tx.assessmentSchemeDraft.findFirst({ where: { id: scheme.draftId!, branchId } });
  if (!draft || draft.status !== SettingStatus.PENDING) throw changed();
  if (draft.approvedSchemeId) return draft.approvedSchemeId;
  const made = await tx.assessmentScheme.create({
    data: {
      branchId,
      hosted: true,
      name: await freeSchemeName(tx, branchId, draft.name),
      totalMax: draft.totalMax,
      examMax: draft.examMax,
      components: { create: draftParts(draft) },
    },
  });
  await tx.assessmentSchemeDraft.update({ where: { id: draft.id }, data: { approvedSchemeId: made.id } });
  return made.id;
}

/// Rows made for schemes teachers wrote: a result template may not take one up (they belong to a teacher and a subject, approved or not).
export async function teacherSchemeRowIds(db: Pick<typeof prisma, "assessmentSchemeDraft">, branchId: string): Promise<string[]> {
  const rows = await db.assessmentSchemeDraft.findMany({
    where: { branchId, approvedSchemeId: { not: null } },
    select: { approvedSchemeId: true },
  });
  return rows.map((r) => r.approvedSchemeId!);
}
