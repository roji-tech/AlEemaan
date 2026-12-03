import { armLabel, isHiddenArm } from "@/lib/academics/class-label";
import { prisma } from "@/lib/db";
import { SessionStatus, type Prisma } from "@prisma/client";
import { isFutureDate, canEditAttendance, calculateAttendanceSummary, AttendanceStatus, type AttendanceCountSummary } from "./rules";
import { resolveBranchRole } from "@/lib/auth/branch-access";
import { dayOf, studentStandingNow } from "@/lib/standing/rules";
import type { BulkMarkAttendanceInput, AttendanceFailure } from "./http";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { attendancePlaces } from "@/lib/attendance/access";
import { CURRENT_PLACE, mayViewPupil } from "@/lib/students/visibility";

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; failure: AttendanceFailure };

export type StudentRollCallEntry = {
  studentId: string;
  admissionNo: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  /// Suspended on this day (task 0045), as the school's records stand now - so only for today and later days; an earlier day never says it. The pupil stays on the roll: a
  /// suspension changes the portal, not the class list, and the teacher marks them present, absent or excused as usual.
  suspended: boolean;
  suspendedUntil: string | null;
  status: AttendanceStatus | null;
  remarks: string | null;
  markedAt: Date | null;
  markedByUserId: string | null;
};

export type RollCallResult = {
  branchId: string;
  className: string;
  arm: string | null;
  date: string;
  students: StudentRollCallEntry[];
  summary: AttendanceCountSummary;
  canEdit: boolean;
};

/**
 * Retrieves the daily roll call roster for a specific branch, class, and date.
 */
export async function getBranchRollCall({
  branchId,
  className,
  arm,
  dateStr,
  actorRole,
  places = null,
}: {
  branchId: string;
  className: string;
  arm?: string | null;
  dateStr: string;
  actorRole: string;
  /// Not an administrator: the enrolments they may take the register of (`attendancePlaces`). A class asked for with pupils but none of theirs is refused.
  places?: Prisma.StudentEnrollmentWhereInput | null;
}): Promise<ServiceResult<RollCallResult>> {
  // 1. Verify branch exists
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, name: true },
  });

  if (!branch) {
    return { ok: false, failure: "NOT_FOUND" };
  }

  // 2. Identify active session for this branch
  const activeSession = await prisma.academicSession.findFirst({
    where: { branchId, status: SessionStatus.ACTIVE, archivedAt: null },
    select: { id: true },
  });

  if (!activeSession) {
    return { ok: false, failure: "SESSION_NOT_ACTIVE" };
  }

  // 3. Fetch active enrollments in this class for the active session
  const asked: Prisma.StudentEnrollmentWhereInput = {
    branchId,
    sessionId: activeSession.id,
    className,
    // The hidden default arm of a class without arms (task 0133) is the whole class: no arm filter.
    ...(arm && !isHiddenArm(arm) ? { arm } : {}),
    status: "ACTIVE",
    student: LIVE_PUPIL,
  };
  const enrollments = await prisma.studentEnrollment.findMany({
    where: places ? { AND: [asked, places] } : asked,
    include: {
      student: {
        select: {
          id: true,
          admissionNo: true,
          firstName: true,
          middleName: true,
          lastName: true,
          standing: true,
          standingUntil: true,
        },
      },
    },
    orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }, { student: { admissionNo: "asc" } }],
  });

  if (places && enrollments.length === 0 && (await prisma.studentEnrollment.count({ where: asked })) > 0) {
    return { ok: false, failure: "UNAUTHORIZED" };
  }

  const studentIds = enrollments.map((e) => e.student.id);
  const targetDate = new Date(`${dateStr}T00:00:00Z`);

  // 4. Fetch existing attendance records for these students on this date
  const existingRecords = await prisma.attendanceRecord.findMany({
    where: {
      branchId,
      date: targetDate,
      studentId: { in: studentIds },
    },
    select: {
      studentId: true,
      status: true,
      remarks: true,
      markedAt: true,
      markedByUserId: true,
    },
  });

  const recordMap = new Map(existingRecords.map((r) => [r.studentId, r]));

  // 5. Combine into roll call roster
  const students: StudentRollCallEntry[] = enrollments.map((e) => {
    const record = recordMap.get(e.student.id);
    const suspended = dateStr >= dayOf(new Date()) && studentStandingNow(e.student, dateStr) === "SUSPENDED";
    return {
      studentId: e.student.id,
      admissionNo: e.student.admissionNo,
      firstName: e.student.firstName,
      middleName: e.student.middleName,
      lastName: e.student.lastName,
      suspended,
      suspendedUntil: suspended && e.student.standingUntil ? dayOf(e.student.standingUntil) : null,
      status: record?.status ?? null,
      remarks: record?.remarks ?? null,
      markedAt: record?.markedAt ?? null,
      markedByUserId: record?.markedByUserId ?? null,
    };
  });

  const summary = calculateAttendanceSummary(students);
  const canEdit = canEditAttendance(actorRole, dateStr);

  return {
    ok: true,
    data: {
      branchId,
      className,
      arm: armLabel(arm) || null,
      date: dateStr,
      students,
      summary,
      canEdit,
    },
  };
}

/**
 * Idempotently records or updates bulk attendance records for a class on a date.
 */
export async function markBranchAttendance({
  branchId,
  actorUserId,
  actorRole,
  input,
  places = null,
}: {
  branchId: string;
  actorUserId: string;
  actorRole: string;
  input: BulkMarkAttendanceInput;
  /// As in `getBranchRollCall`: every pupil marked must be inside it.
  places?: Prisma.StudentEnrollmentWhereInput | null;
}): Promise<ServiceResult<{ count: number; date: string; summary: AttendanceCountSummary }>> {
  const { date: dateStr, records, source } = input;

  // 1. Validate date and edit window
  if (isFutureDate(dateStr)) {
    return { ok: false, failure: "FUTURE_DATE_NOT_ALLOWED" };
  }

  if (!canEditAttendance(actorRole, dateStr)) {
    return { ok: false, failure: "EDIT_WINDOW_EXPIRED" };
  }

  // 2. Verify branch exists
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true },
  });

  if (!branch) {
    return { ok: false, failure: "NOT_FOUND" };
  }

  const targetDate = new Date(`${dateStr}T00:00:00Z`);

  // 3. Marking needs an active session, and every student must be a live, ENROLLED student of THIS branch, listed once (A2).
  const activeSession = await prisma.academicSession.findFirst({
    where: { branchId, status: SessionStatus.ACTIVE, archivedAt: null },
    select: { id: true },
  });
  if (!activeSession) {
    return { ok: false, failure: "SESSION_NOT_ACTIVE" };
  }
  const ids = records.map((r) => r.studentId);
  if (new Set(ids).size !== ids.length) {
    return { ok: false, failure: "INVALID_STUDENTS" };
  }
  const enrolled = await prisma.studentEnrollment.findMany({
    where: { branchId, sessionId: activeSession.id, status: "ACTIVE", studentId: { in: ids }, student: { ...LIVE_PUPIL, branchId } },
    select: { studentId: true },
  });
  if (enrolled.length !== ids.length) {
    return { ok: false, failure: "INVALID_STUDENTS" };
  }
  if (places) {
    const theirs = await prisma.studentEnrollment.count({
      where: { AND: [{ branchId, sessionId: activeSession.id, status: "ACTIVE", studentId: { in: ids } }, places] },
    });
    if (theirs !== ids.length) return { ok: false, failure: "UNAUTHORIZED" };
  }

  // 4. Upsert records inside one transaction; an existing record must already belong to this branch (A3), else everything rolls back.
  let crossBranch = false;
  await prisma
    .$transaction(async (tx) => {
      for (const item of records) {
        const existing = await tx.attendanceRecord.findUnique({
          where: { studentId_date: { studentId: item.studentId, date: targetDate } },
          select: { branchId: true },
        });
        if (existing && existing.branchId !== branchId) {
          crossBranch = true;
          throw new Error("CROSS_BRANCH_RECORD");
        }
        await tx.attendanceRecord.upsert({
          where: { studentId_date: { studentId: item.studentId, date: targetDate } },
          create: {
            branchId,
            studentId: item.studentId,
            date: targetDate,
            status: item.status,
            remarks: item.remarks ?? null,
            source,
            markedByUserId: actorUserId,
          },
          update: {
            status: item.status,
            remarks: item.remarks ?? null,
            source,
            markedByUserId: actorUserId,
          },
        });
      }

      // 5. Audit Log (Zero PII: IDs and count only)
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: "ATTENDANCE_RECORDED",
          targetType: "AttendanceRecord",
          targetId: branchId,
          afterValue: {
            branchId,
            date: dateStr,
            recordCount: records.length,
            source,
          },
        },
      });
    })
    .catch((error: unknown) => {
      // The refusal after a write must roll back (ADR 0002): throwing inside the transaction does that; here it becomes an answer.
      if (crossBranch) return;
      throw error;
    });
  if (crossBranch) {
    return { ok: false, failure: "INVALID_STUDENTS" };
  }

  const summary = calculateAttendanceSummary(records);

  return {
    ok: true,
    data: {
      count: records.length,
      date: dateStr,
      summary,
    },
  };
}

/**
 * Retrieves full attendance history for a single student.
 */
export async function getStudentAttendanceHistory(
  studentId: string,
  userId: string,
): Promise<
  ServiceResult<{
    student: {
      id: string;
      admissionNo: string;
      firstName: string;
      lastName: string;
    };
    records: Array<{
      id: string;
      date: string;
      status: AttendanceStatus;
      remarks: string | null;
      markedAt: Date;
    }>;
    summary: AttendanceCountSummary;
  }>
> {
  const student = await prisma.studentRecord.findFirst({
    where: { id: studentId, archivedAt: null },
    select: {
      id: true,
      branchId: true,
      admissionNo: true,
      firstName: true,
      lastName: true,
    },
  });

  // Unknown student and a student of a branch the caller has nothing to do with look the same (A4).
  if (!student || !(await resolveBranchRole(userId, student.branchId))) {
    return { ok: false, failure: "NOT_FOUND" };
  }
  // So does a pupil the caller may not read (task 0139), unless they keep the register of the pupil's class (as its class teacher or by an attendance grant).
  if (!(await mayViewPupil(userId, student.id))) {
    const kept = await prisma.studentEnrollment.count({
      where: {
        AND: [{ studentId: student.id, branchId: student.branchId, ...CURRENT_PLACE }, await attendancePlaces(student.branchId, userId)],
      },
    });
    if (kept === 0) return { ok: false, failure: "NOT_FOUND" };
  }

  const records = await prisma.attendanceRecord.findMany({
    where: { studentId },
    orderBy: { date: "desc" },
    select: {
      id: true,
      date: true,
      status: true,
      remarks: true,
      markedAt: true,
    },
  });

  const mapped = records.map((r) => ({
    id: r.id,
    date: r.date.toISOString().slice(0, 10),
    status: r.status,
    remarks: r.remarks,
    markedAt: r.markedAt,
  }));

  const summary = calculateAttendanceSummary(mapped);

  return {
    ok: true,
    data: {
      student: { id: student.id, admissionNo: student.admissionNo, firstName: student.firstName, lastName: student.lastName },
      records: mapped,
      summary,
    },
  };
}
