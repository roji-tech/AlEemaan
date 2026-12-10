import { optionalCounts } from "@/lib/academics/optional-subjects";
import { offeredTo, offeringRule, subjectsOfArms } from "@/lib/academics/arm-subjects";
import { ResultStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { classLabel } from "@/lib/academics/class-label";
import { usesDepartmentsIn } from "@/lib/academics/departments-setting";
import { branchDefaultScale, branchDefaultScheme, marksSetupFor } from "@/lib/academics/marks-setup";
import { dayNumber, progressOf } from "@/lib/academics/session-progress";
import { staffPermissionsIn, staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { agreed, anyTeacherSchemes, schemeKey, teacherSchemes } from "@/lib/academics/subject-schemes";
import { ConflictError } from "@/lib/academics/structure";
import { teachingArms, type TeachingArm, classTeacherSelect, classTeachersOf } from "@/lib/academics/teaching";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { resolveSchoolTimeZone } from "@/lib/question-bank/school-day";
import { schoolDay } from "@/lib/students/list-filters";
import { CURRENT_PLACE } from "@/lib/students/visibility";

// What a member of staff's overview and class page show (task 0139): read only, and only about the branches they hold a staff role in (the caller passes those, from their ACTIVE
// memberships) and the arms they are class teacher of or teach. "Today" is the school's calendar day.

export type StaffBranch = { branchId: string; branchName: string; role: Role };

export type MarksCount = { expected: number; entered: number; draft: number; submitted: number; approved: number; published: number };
const NO_MARKS: MarksCount = { expected: 0, entered: 0, draft: 0, submitted: 0, approved: 0, published: 0 };
export const addMarks = (a: MarksCount, b: MarksCount): MarksCount => ({
  expected: a.expected + b.expected,
  entered: a.entered + b.entered,
  draft: a.draft + b.draft,
  submitted: a.submitted + b.submitted,
  approved: a.approved + b.approved,
  published: a.published + b.published,
});

type StatusRow = { classArmId: string; subjectId: string; status: ResultStatus; count: number };

/// The marks of one subject in one arm this term against the pupils there now. A result left behind by a pupil who has since moved never makes "entered" pass "expected".
export function marksOf(rows: readonly StatusRow[], armId: string, subjectId: string, pupils: number): MarksCount {
  const mine = rows.filter((r) => r.classArmId === armId && r.subjectId === subjectId);
  const of = (...statuses: ResultStatus[]) => mine.filter((r) => statuses.includes(r.status)).reduce((n, r) => n + r.count, 0);
  return {
    expected: pupils,
    entered: Math.min(pupils, of("DRAFT", "SUBMITTED", "APPROVED", "PUBLISHED", "LOCKED")),
    draft: of("DRAFT"),
    submitted: of("SUBMITTED"),
    approved: of("APPROVED"),
    published: of("PUBLISHED", "LOCKED"),
  };
}

export const todayText = (now = new Date()) => schoolDay(now, resolveSchoolTimeZone());

export type TermNow = { id: string; label: string; day: number | null; of: number | null; left: number | null };

/// The branch's active session and its current term: the one marked current, else the one today falls in.
export async function termNow(branchId: string, today = todayText()): Promise<{ session: string | null; term: TermNow | null }> {
  const session = await prisma.academicSession.findFirst({
    where: { branchId, status: "ACTIVE", archivedAt: null },
    select: {
      label: true,
      periods: { where: { archivedAt: null }, orderBy: { ordinal: "asc" } },
    },
  });
  if (!session) return { session: null, term: null };
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const term =
    session.periods.find((p) => p.isCurrent) ??
    session.periods.find((p) => iso(p.startDate) <= today && (p.endDate === null || iso(p.endDate) >= today));
  if (!term) return { session: session.label, term: null };
  const progress = term.endDate ? progressOf({ startDate: iso(term.startDate), endDate: iso(term.endDate) }, dayNumber(today)) : null;
  return {
    session: session.label,
    term: { id: term.id, label: term.label, day: progress?.day ?? null, of: progress?.of ?? null, left: progress?.left ?? null },
  };
}

export type NextBreak = { label: string; start: string; end: string; startsIn: number };

/// The next break the school has set in the active session that is not over yet; `startsIn` 0 or less means it is on now.
async function nextBreak(branchId: string, today: string): Promise<NextBreak | null> {
  const found = await prisma.academicBreak.findFirst({
    where: {
      branchId,
      archivedAt: null,
      endDate: { gte: new Date(`${today}T00:00:00Z`) },
      period: { archivedAt: null, session: { status: "ACTIVE", archivedAt: null } },
    },
    orderBy: [{ startDate: "asc" }, { id: "asc" }],
  });
  if (!found) return null;
  const start = found.startDate.toISOString().slice(0, 10);
  return { label: found.label, start, end: found.endDate.toISOString().slice(0, 10), startsIn: dayNumber(start) - dayNumber(today) };
}

export type BranchToday = StaffBranch & {
  session: string | null;
  term: TermNow | null;
  nextBreak: NextBreak | null;
  departments: { name: string; isHead: boolean }[];
};

export async function branchesToday(userId: string, branches: readonly StaffBranch[]): Promise<BranchToday[]> {
  const today = todayText();
  const ids = branches.map((b) => b.branchId);
  const [useDepartments, memberships] = await Promise.all([
    usesDepartmentsIn(ids),
    prisma.departmentMember.findMany({
      where: { branchId: { in: ids }, staffRecord: { userId, archivedAt: null }, department: { archivedAt: null } },
      select: { branchId: true, isHead: true, department: { select: { name: true } } },
      orderBy: { department: { name: "asc" } },
    }),
  ]);
  return Promise.all(
    branches.map(async (b) => ({
      ...b,
      ...(await termNow(b.branchId, today)),
      nextBreak: await nextBreak(b.branchId, today),
      departments: useDepartments[b.branchId]
        ? memberships.filter((m) => m.branchId === b.branchId).map((m) => ({ name: m.department.name, isHead: m.isHead }))
        : [],
    })),
  );
}

export type MyClass = TeachingArm & {
  branchName: string;
  pupils: number;
  /// This term's marks in the subjects this person may enter for the arm; `null` when there are none to enter or no current term.
  marks: MarksCount | null;
};
export type MySubject = { id: string; name: string; branchName: string; classes: { armId: string; label: string }[] };
export type MyTeaching = { classes: MyClass[]; subjects: MySubject[]; pupils: number; marks: MarksCount | null };

export async function pupilsByArm(armIds: string[]): Promise<Map<string, number>> {
  if (armIds.length === 0) return new Map();
  const rows = await prisma.studentEnrollment.groupBy({
    by: ["classArmId"],
    where: { ...CURRENT_PLACE, classArmId: { in: armIds }, student: LIVE_PUPIL },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.classArmId!, r._count._all]));
}

export async function statusRows(periodIds: string[], armIds: string[]): Promise<StatusRow[]> {
  if (periodIds.length === 0 || armIds.length === 0) return [];
  const rows = await prisma.result.groupBy({
    by: ["classArmId", "subjectId", "status"],
    where: { periodId: { in: periodIds }, classArmId: { in: armIds }, student: LIVE_PUPIL },
    _count: { _all: true },
  });
  return rows.map((r) => ({ classArmId: r.classArmId, subjectId: r.subjectId, status: r.status, count: r._count._all }));
}

export async function myTeaching(userId: string, branches: readonly StaffBranch[], today: BranchToday[]): Promise<MyTeaching> {
  const ids = branches.map((b) => b.branchId);
  const arms = await teachingArms(userId, ids);
  if (arms.length === 0) return { classes: [], subjects: [], pupils: 0, marks: null };
  const armIds = arms.map((a) => a.armId);
  const periodOf = new Map(today.map((t) => [t.branchId, t.term?.id]));
  const [pupils, optional, permissions, offerings, rules, results] = await Promise.all([
    pupilsByArm(armIds),
    optionalCounts(armIds),
    staffPermissionsIn(ids),
    prisma.subjectOffering.findMany({
      where: { classGroupId: { in: arms.map((a) => a.classGroupId) }, subject: { archivedAt: null } },
      select: { classGroupId: true, subjectId: true },
    }),
    subjectsOfArms(armIds),
    statusRows(
      today.flatMap((t) => (t.term ? [t.term.id] : [])),
      armIds,
    ),
  ]);
  const branchOf = new Map(branches.map((b) => [b.branchId, b]));
  const classes: MyClass[] = arms.map((arm) => {
    const branch = branchOf.get(arm.branchId)!;
    const count = pupils.get(arm.armId) ?? 0;
    // The same rule as `mayEnterResults` for a teacher: assigned subjects, and every subject of their own class while the branch allows it.
    const enterable = new Set(branch.role === Role.NON_TEACHING_STAFF ? [] : arm.subjects.map((s) => s.id));
    if (branch.role !== Role.NON_TEACHING_STAFF && arm.isClassTeacher && permissions.get(arm.branchId)!.classTeacherEnterMarks)
      for (const o of offerings)
        if (o.classGroupId === arm.classGroupId && rules.get(arm.armId)?.studied.has(o.subjectId)) enterable.add(o.subjectId);
    const marks =
      periodOf.get(arm.branchId) && enterable.size > 0
        ? // An optional subject expects marks only for the pupils who take it (task 0148).
          [...enterable]
            .map((subjectId) => marksOf(results, arm.armId, subjectId, optional.get(`${arm.armId}|${subjectId}`) ?? count))
            .reduce(addMarks, NO_MARKS)
        : null;
    return { ...arm, branchName: branch.branchName, pupils: count, marks };
  });
  const subjects = new Map<string, MySubject>();
  for (const c of classes)
    for (const s of c.subjects) {
      const known = subjects.get(s.id) ?? { id: s.id, name: s.name, branchName: c.branchName, classes: [] };
      known.classes.push({ armId: c.armId, label: c.label });
      subjects.set(s.id, known);
    }
  const counted = classes.flatMap((c) => (c.marks ? [c.marks] : []));
  return {
    classes,
    subjects: [...subjects.values()].sort((a, b) => a.name.localeCompare(b.name) || a.branchName.localeCompare(b.branchName)),
    pupils: classes.reduce((n, c) => n + c.pupils, 0),
    marks: counted.length > 0 ? counted.reduce(addMarks, NO_MARKS) : null,
  };
}

export type Grading = {
  key: string;
  branchName: string;
  /// The classes this applies to (for the branch's default, those among the ones asked about that use it).
  classes: string[];
  isDefault: boolean;
  /// Set for a teacher's own scheme: the subject it is for; `pending` while it waits for approval.
  subject: string | null;
  pending: boolean;
  scheme: { name: string; total: number; exam: number; parts: { name: string; max: number }[] } | null;
  bands: { min: number; max: number; letter: string; remark: string }[] | null;
  problem: string | null;
};

type Setup = Awaited<ReturnType<typeof marksSetupFor>>;
function gradingFrom(branchName: string, key: string, setup: Setup | null, problem: string | null): Grading {
  const scheme = setup?.scheme;
  const scale = setup?.scale;
  return {
    key,
    branchName,
    classes: [],
    isDefault: key.endsWith(":default"),
    subject: null,
    pending: false,
    scheme: scheme
      ? {
          name: scheme.name,
          total: Number(scheme.totalMax),
          exam: Number(scheme.examMax),
          parts: scheme.components.map((c) => ({ name: c.name, max: Number(c.maxScore) })),
        }
      : null,
    bands: scale
      ? scale.bands.map((b) => ({ min: Number(b.minScore), max: Number(b.maxScore), letter: b.letter, remark: b.remark }))
      : null,
    problem,
  };
}

/// How marks are made up and graded: for each of the given classes, grouped where they share it; for a branch with none given, its default.
export async function gradingFor(
  branches: readonly { branchId: string; branchName: string }[],
  arms: readonly Pick<TeachingArm, "branchId" | "classGroupId" | "label">[],
): Promise<Grading[]> {
  const groups: Grading[] = [];
  for (const branch of branches) {
    const mine = arms.filter((a) => a.branchId === branch.branchId);
    if (mine.length === 0) {
      const [scheme, scale] = await Promise.all([branchDefaultScheme(branch.branchId), branchDefaultScale(branch.branchId)]);
      groups.push(gradingFrom(branch.branchName, `${branch.branchId}:default`, { scheme, scale }, null));
      continue;
    }
    // Each class group is looked up once, together: a branch with many classes must not wait for them one after another.
    const found = new Map<string, Setup | string>(
      await Promise.all(
        [...new Set(mine.map((a) => a.classGroupId))].map(
          async (classGroupId) =>
            [
              classGroupId,
              await marksSetupFor(branch.branchId, classGroupId).catch((error: unknown) => {
                // A template that names an archived scheme or scale: said in its own words, as mark entry says it. Anything else is a real failure.
                if (error instanceof ConflictError) return error.message;
                throw error;
              }),
            ] as const,
        ),
      ),
    );
    for (const arm of mine) {
      const setup = found.get(arm.classGroupId)!;
      const key =
        typeof setup === "string"
          ? `${branch.branchId}:${setup}`
          : `${branch.branchId}:${setup.scheme?.id ?? "none"}:${setup.scale?.id ?? "none"}`;
      let group = groups.find((g) => g.key === key);
      if (!group) {
        group = gradingFrom(branch.branchName, key, typeof setup === "string" ? null : setup, typeof setup === "string" ? setup : null);
        groups.push(group);
      }
      group.classes.push(arm.label);
    }
  }
  return groups;
}

/// The teachers' own schemes in force (task 0139), one entry per subject and scheme with the arms it marks: of the given arms, or of the whole branch (`null`).
async function subjectGrading(branch: { branchId: string; branchName: string }, armIds: readonly string[] | null): Promise<Grading[]> {
  const { branchId } = branch;
  if ((armIds && armIds.length === 0) || !(await anyTeacherSchemes(branchId))) return [];
  const arms = await prisma.classArm.findMany({
    where: { branchId, archivedAt: null, classGroup: { archivedAt: null }, ...(armIds ? { id: { in: [...armIds] } } : {}) },
    orderBy: [{ classGroup: { sortOrder: "asc" } }, { classGroup: { name: "asc" } }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      classGroupId: true,
      categoryId: true,
      classGroup: { select: { name: true } },
      ...classTeacherSelect,
    },
  });
  const [offerings, assignments, permissions] = await Promise.all([
    prisma.subjectOffering.findMany({
      where: { branchId, classGroupId: { in: arms.map((a) => a.classGroupId) }, subject: { archivedAt: null } },
      orderBy: { subject: { name: "asc" } },
      select: { classGroupId: true, subjectId: true, ...offeringRule, subject: { select: { name: true } } },
    }),
    prisma.staffSubjectAssignment.findMany({
      where: { branchId, classArmId: { in: arms.map((a) => a.id) }, staffRecord: { archivedAt: null } },
      select: { classArmId: true, subjectId: true, staffRecord: { select: { userId: true } } },
    }),
    staffPermissionsOf(branchId),
  ]);
  // Who marks each subject in each arm: the same rule mark entry applies (`sheetSubjectScheme`).
  const markers = (arm: (typeof arms)[number], subjectId: string): string[] => {
    const assigned = assignments.filter((a) => a.classArmId === arm.id && a.subjectId === subjectId);
    if (assigned.length > 0) return assigned.flatMap((a) => (a.staffRecord.userId ? [a.staffRecord.userId] : []));
    if (!permissions.classTeacherEnterMarks) return [];
    return classTeachersOf(arm).flatMap((t) => (t.userId ? [t.userId] : []));
  };
  const studies = (arm: (typeof arms)[number], o: (typeof offerings)[number]) =>
    o.classGroupId === arm.classGroupId && offeredTo(o, arm.categoryId) !== null;
  const everyone = arms.flatMap((arm) => offerings.filter((o) => studies(arm, o)).flatMap((o) => markers(arm, o.subjectId)));
  const schemes = await teacherSchemes(branchId, [...new Set(everyone)], [...new Set(offerings.map((o) => o.subjectId))]);
  if (schemes.size === 0) return [];
  const scales = new Map<string, Setup["scale"]>();
  const found: Grading[] = [];
  for (const offering of offerings)
    for (const arm of arms.filter((a) => studies(a, offering))) {
      const own = agreed(markers(arm, offering.subjectId).map((userId) => schemes.get(`${userId}|${offering.subjectId}`)));
      if (!own) continue;
      if (!scales.has(arm.classGroupId))
        scales.set(
          arm.classGroupId,
          await marksSetupFor(branchId, arm.classGroupId)
            .then((s) => s.scale)
            .catch((error: unknown) => {
              if (error instanceof ConflictError) return null;
              throw error;
            }),
        );
      const scale = scales.get(arm.classGroupId) ?? null;
      const key = `${branchId}:${offering.subjectId}:${schemeKey(own)}:${scale?.id ?? "none"}`;
      let group = found.find((g) => g.key === key);
      if (!group) {
        group = {
          ...gradingFrom(branch.branchName, key, { scheme: null, scale }, null),
          subject: offering.subject.name,
          pending: own.pending,
          scheme: {
            name: own.name,
            total: Number(own.totalMax),
            exam: Number(own.examMax),
            parts: own.components.map((c) => ({ name: c.name, max: Number(c.maxScore) })),
          },
        };
        found.push(group);
      }
      group.classes.push(classLabel(arm.classGroup.name, arm));
    }
  return found;
}

/// The grading in use in one branch (the Results page and the overview): its default first, naming those of the given classes that use it, then whatever differs from it, then the
/// teachers' own subject schemes in the arms asked about (`subjectArms`: `null` for every arm of the branch).
export async function gradingInUse(
  branch: { branchId: string; branchName: string },
  arms: readonly Pick<TeachingArm, "branchId" | "classGroupId" | "label">[],
  subjectArms: readonly string[] | null = [],
): Promise<Grading[]> {
  const [scheme, scale, subjects] = await Promise.all([
    branchDefaultScheme(branch.branchId),
    branchDefaultScale(branch.branchId),
    subjectGrading(branch, subjectArms),
  ]);
  const sameAsDefault = `${branch.branchId}:${scheme?.id ?? "none"}:${scale?.id ?? "none"}`;
  const mine = arms.filter((a) => a.branchId === branch.branchId);
  const byClass = mine.length > 0 ? await gradingFor([branch], mine) : [];
  const base = gradingFrom(branch.branchName, `${branch.branchId}:default`, { scheme, scale }, null);
  base.classes = [...new Set(byClass.find((g) => g.key === sameAsDefault)?.classes ?? [])];
  return [base, ...byClass.filter((g) => g.key !== sameAsDefault), ...subjects];
}

/// The grading in use in one branch as one person sees it: an administrator of it, every class of the branch; other staff, the classes they are class or subject teacher of.
export async function branchGrading(userId: string, branchId: string, role: Role): Promise<Grading[]> {
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { name: true } });
  if (!branch) return [];
  const arms =
    role === Role.ADMIN
      ? (
          await prisma.classGroup.findMany({
            where: { branchId, archivedAt: null },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true },
          })
        ).map((g) => ({ branchId, classGroupId: g.id, label: g.name }))
      : await teachingArms(userId, [branchId]);
  const subjectArms = role === Role.ADMIN ? null : arms.map((a) => (a as TeachingArm).armId);
  return gradingInUse({ branchId, branchName: branch.name }, arms, subjectArms);
}
