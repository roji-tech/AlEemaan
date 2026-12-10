import { Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { classLabel } from "@/lib/academics/class-label";
import {
  ALL_TERMS_PERIOD,
  broadsheetBannerLabel,
  buildBroadsheetRows,
  type BroadsheetData,
  type BroadsheetStudent,
  type BroadsheetSubject,
} from "@/lib/academics/broadsheet-rules";
import { branchDefaultScale, marksSetupFor } from "@/lib/academics/marks-setup";
import { orderBySubjectAdded } from "@/lib/academics/report-card-rules";
import { offeredTo, offeringRule } from "@/lib/academics/arm-subjects";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { ConflictError, ForbiddenError } from "@/lib/academics/structure";
import { isClassTeacherOf, teachingArms } from "@/lib/academics/teaching";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { profileFor } from "@/lib/settings/branch-profile";

// Combined results (broadsheet) for one class arm and term or whole session: who may open it (administrators of the branch always; class teachers of that arm while the branch
// setting `classTeacherViewBroadsheet` is on), and the table rows sorted by overall percentage descending with competition ranking.

const PUBLISHED = ["PUBLISHED", "LOCKED"] as const;
const id = z.string().trim().min(1);
const num = (v: { toString(): string }) => Number(v.toString());

export const broadsheetOptionsQuery = z.object({ branchId: id });
export const broadsheetQuery = z.object({
  branchId: id,
  sessionId: id,
  periodId: id,
  classArmId: id,
  includeUnpublished: z.enum(["true", "false"]).optional(),
});

export async function mayViewBroadsheet(userId: string, role: Role, branchId: string, classArmId: string): Promise<boolean> {
  if (role === Role.ADMIN) return true;
  if (role !== Role.TEACHING_STAFF) return false;
  if (!(await staffPermissionsOf(branchId)).classTeacherViewBroadsheet) return false;
  return isClassTeacherOf(userId, branchId, classArmId);
}

export async function broadsheetOptions(userId: string, role: Role, branchId: string) {
  const sessions = await prisma.academicSession.findMany({
    where: { branchId, archivedAt: null, status: { in: ["ACTIVE", "CLOSED"] } },
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
    select: {
      id: true,
      label: true,
      status: true,
      periods: {
        where: { archivedAt: null },
        orderBy: [{ ordinal: "asc" }],
        select: { id: true, label: true, ordinal: true, isCurrent: true },
      },
    },
  });

  type ArmOption = { id: string; label: string; classGroupId: string };
  let arms: ArmOption[] = [];
  let disabledBySetting = false;

  if (role === Role.ADMIN) {
    const rows = await prisma.classArm.findMany({
      where: { branchId, archivedAt: null, classGroup: { archivedAt: null } },
      orderBy: [{ classGroup: { sortOrder: "asc" } }, { classGroup: { name: "asc" } }, { name: "asc" }],
      select: { id: true, name: true, classGroup: { select: { id: true, name: true } } },
    });
    arms = rows.map((a) => ({ id: a.id, label: classLabel(a.classGroup.name, a), classGroupId: a.classGroup.id }));
  } else if (role === Role.TEACHING_STAFF) {
    const permissions = await staffPermissionsOf(branchId);
    if (!permissions.classTeacherViewBroadsheet) {
      disabledBySetting = true;
    } else {
      const mine = await teachingArms(userId, [branchId]);
      arms = mine.filter((a) => a.isClassTeacher).map((a) => ({ id: a.armId, label: a.label, classGroupId: a.classGroupId }));
    }
  }

  return {
    sessions: sessions.map((s) => ({
      id: s.id,
      label: s.label,
      status: s.status,
      periods: s.periods.map((p) => ({ id: p.id, label: p.label, isCurrent: p.isCurrent })),
    })),
    arms,
    canIncludeUnpublished: role === Role.ADMIN,
    disabledBySetting,
  };
}

export async function getBroadsheet(
  actor: { userId: string; role: Role },
  branchId: string,
  q: z.infer<typeof broadsheetQuery>,
): Promise<BroadsheetData> {
  const includeUnpublished = q.includeUnpublished === "true";
  if (includeUnpublished && actor.role !== Role.ADMIN) {
    throw new ForbiddenError("Only an administrator can include unpublished results.");
  }
  if (!(await mayViewBroadsheet(actor.userId, actor.role, branchId, q.classArmId))) {
    throw new ForbiddenError("Only an administrator or this class's class teacher can view its broadsheet.");
  }

  const [branch, profile, session, arm] = await Promise.all([
    prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, name: true } }),
    profileFor(branchId),
    prisma.academicSession.findFirst({
      where: { id: q.sessionId, branchId, archivedAt: null },
      select: {
        id: true,
        label: true,
        arabicText: true,
        status: true,
        periods: {
          where: { archivedAt: null },
          orderBy: [{ ordinal: "asc" }],
          select: { id: true, label: true, ordinal: true },
        },
      },
    }),
    prisma.classArm.findFirst({
      where: { id: q.classArmId, branchId, archivedAt: null, classGroup: { archivedAt: null } },
      select: {
        id: true,
        name: true,
        arabicText: true,
        classGroupId: true,
        categoryId: true,
        classGroup: { select: { id: true, name: true, gradeLabel: true, arabicText: true } },
      },
    }),
  ]);

  if (!branch || !session || !arm) {
    throw new ConflictError("That session, term or class arm does not exist in this branch.");
  }

  const singlePeriod = q.periodId === ALL_TERMS_PERIOD ? null : (session.periods.find((p) => p.id === q.periodId) ?? null);
  if (q.periodId !== ALL_TERMS_PERIOD && !singlePeriod) {
    throw new ConflictError("That term does not exist in this session.");
  }
  const targetPeriods = singlePeriod ? [singlePeriod] : session.periods;
  if (targetPeriods.length === 0) {
    throw new ConflictError("This session has no terms yet.");
  }

  const enrollmentStatuses = session.status === "ACTIVE" ? (["ACTIVE"] as const) : (["ACTIVE", "PROMOTED", "REPEATED", "ALUMNI"] as const);

  const [offeredAll, enrollments, allResults] = await Promise.all([
    prisma.subjectOffering.findMany({
      where: { branchId, classGroupId: arm.classGroupId, subject: { archivedAt: null } },
      select: {
        ...offeringRule,
        subjectId: true,
        createdAt: true,
        sortOrder: true,
        subject: { select: { id: true, name: true, arabicText: true, catalog: { select: { arabicText: true } } } },
      },
    }),
    prisma.studentEnrollment.findMany({
      where: { branchId, sessionId: session.id, classArmId: arm.id, status: { in: [...enrollmentStatuses] }, student: LIVE_PUPIL },
      select: {
        student: { select: { id: true, firstName: true, middleName: true, lastName: true, arabicText: true, admissionNo: true } },
      },
    }),
    prisma.result.findMany({
      where: { branchId, classArmId: arm.id, periodId: { in: targetPeriods.map((p) => p.id) }, student: LIVE_PUPIL },
      select: {
        studentId: true,
        subjectId: true,
        periodId: true,
        status: true,
        total: true,
        maxScore: true,
        student: { select: { id: true, firstName: true, middleName: true, lastName: true, arabicText: true, admissionNo: true } },
        subject: { select: { id: true, name: true, arabicText: true, catalog: { select: { arabicText: true } } } },
      },
    }),
  ]);

  // Task 0162: only the subjects this arm's category studies get a column (a mark already entered still shows, below).
  const offered = offeredAll.filter((o) => offeredTo(o, arm.categoryId));

  let scale = null;
  try {
    scale = (await marksSetupFor(branchId, arm.classGroupId)).scale;
  } catch {
    scale = await branchDefaultScale(branchId);
  }

  const unpublishedCount = allResults.filter((r) => !(PUBLISHED as readonly string[]).includes(r.status)).length;
  const visibleResults = includeUnpublished ? allResults : allResults.filter((r) => (PUBLISHED as readonly string[]).includes(r.status));

  const subjectMap = new Map<string, { subjectId: string; subject: { name: string }; arabicText: string | null }>();
  for (const o of offered) {
    subjectMap.set(o.subject.id, {
      subjectId: o.subject.id,
      subject: { name: o.subject.name },
      arabicText: o.subject.arabicText ?? o.subject.catalog?.arabicText ?? null,
    });
  }
  for (const r of visibleResults) {
    if (!subjectMap.has(r.subjectId)) {
      subjectMap.set(r.subjectId, {
        subjectId: r.subjectId,
        subject: { name: r.subject.name },
        arabicText: r.subject.arabicText ?? r.subject.catalog?.arabicText ?? null,
      });
    }
  }
  const orderedSubjects = orderBySubjectAdded(
    [...subjectMap.values()],
    new Map(offered.map((o) => [o.subjectId, o.createdAt.getTime()])),
    new Map(offered.flatMap((o) => (o.sortOrder === null ? [] : [[o.subjectId, o.sortOrder] as [string, number]]))),
  );
  const subjects: BroadsheetSubject[] = orderedSubjects.map((s) => ({
    id: s.subjectId,
    name: s.subject.name,
    arabicText: s.arabicText,
  }));

  const studentMap = new Map<string, BroadsheetStudent>();
  const addStudent = (st: {
    id: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
    arabicText: string | null;
    admissionNo: string;
  }) => {
    if (studentMap.has(st.id)) return;
    studentMap.set(st.id, {
      id: st.id,
      roll: st.admissionNo,
      name: [st.firstName, st.middleName, st.lastName].filter(Boolean).join(" "),
      arabicText: st.arabicText,
    });
  };
  for (const e of enrollments) addStudent(e.student);
  for (const r of visibleResults) addStudent(r.student);

  const marks = visibleResults.map((r) => ({
    studentId: r.studentId,
    subjectId: r.subjectId,
    periodId: r.periodId,
    total: num(r.total),
    max: num(r.maxScore),
  }));

  const gradeBands = scale ? scale.bands.map((b) => ({ min: num(b.minScore), max: num(b.maxScore), letter: b.letter })) : [];
  const rows = buildBroadsheetRows([...studentMap.values()], subjects, marks, gradeBands);
  const completedTermCount = new Set(visibleResults.map((r) => r.periodId)).size;

  return {
    school: { name: profile.schoolName },
    branch,
    class: {
      group: arm.classGroup.name,
      arm: arm.name,
      label: classLabel(arm.classGroup.name, arm),
      gradeLabel: arm.classGroup.gradeLabel,
      arabicText: arm.classGroup.arabicText,
      armArabicText: arm.arabicText,
    },
    session: { id: session.id, label: session.label, arabicText: session.arabicText },
    period: singlePeriod ? { id: singlePeriod.id, label: singlePeriod.label } : null,
    bannerLabel: broadsheetBannerLabel(singlePeriod, completedTermCount, session.periods.length),
    preview: includeUnpublished,
    unpublishedCount,
    subjects,
    rows,
  };
}
