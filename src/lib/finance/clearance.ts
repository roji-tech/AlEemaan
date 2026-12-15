import { InvoiceStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { classLabel } from "@/lib/academics/class-label";
import { FinanceError } from "@/lib/finance/service";

// Fee clearance (task 0191): that a pupil is CLEARED for a term (school fees and any other fees), marked by a person. It identifies only: no report card or access code is withheld because of it.
// Financial: the routes allow administrators of the branch (and superadmins); teachers and the family portal never read it. Every mark and unmark is audited with who did it.

export const CLEARANCE_BATCH_MAX = 200;
export const CLEARANCE_LIST_MAX = 500;

/// What the pupil's invoice for the term says, as a hint for the person marking: it never marks anyone by itself.
export type InvoiceHint = "PAID" | "PART" | "UNPAID" | "NONE";

const hintOf = (status: InvoiceStatus | undefined): InvoiceHint =>
  status === InvoiceStatus.PAID || status === InvoiceStatus.WAIVED
    ? "PAID"
    : status === InvoiceStatus.PARTIALLY_PAID
      ? "PART"
      : status === InvoiceStatus.UNPAID
        ? "UNPAID"
        : "NONE";

async function periodOf(branchId: string, periodId: string) {
  const period = await prisma.academicPeriod.findFirst({
    where: { id: periodId, branchId, archivedAt: null },
    select: { id: true, label: true, sessionId: true, session: { select: { label: true } } },
  });
  if (!period) throw new FinanceError("That term does not exist in this branch.", "NOT_FOUND");
  return period;
}

/// The pupils (of the ids given, or all) that are cleared for the term.
export async function clearedIds(branchId: string, periodId: string, studentIds?: readonly string[]): Promise<Set<string>> {
  const rows = await prisma.feeClearance.findMany({
    where: { branchId, periodId, ...(studentIds ? { studentId: { in: [...studentIds] } } : {}) },
    select: { studentId: true },
  });
  return new Set(rows.map((r) => r.studentId));
}

export type ClearanceRow = {
  studentId: string;
  name: string;
  admissionNo: string;
  className: string;
  cleared: boolean;
  note: string | null;
  invoice: InvoiceHint;
};

/// The pupils enrolled for the term's session (the class or arm asked for, or all), with whether each is cleared and what their invoice says. At most CLEARANCE_LIST_MAX: narrow by class beyond that.
export async function clearanceList(
  branchId: string,
  periodId: string,
  filter: { classGroupId?: string; classArmId?: string; q?: string },
): Promise<{ term: string; rows: ClearanceRow[]; total: number; cleared: number; truncated: boolean }> {
  const period = await periodOf(branchId, periodId);
  const q = filter.q?.trim();
  const where = {
    branchId,
    sessionId: period.sessionId,
    status: "ACTIVE" as const,
    student: {
      ...LIVE_PUPIL,
      ...(q
        ? {
            OR: [
              { firstName: { contains: q, mode: "insensitive" as const } },
              { lastName: { contains: q, mode: "insensitive" as const } },
              { admissionNo: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    ...(filter.classArmId
      ? { classArmId: filter.classArmId }
      : filter.classGroupId
        ? { classArm: { classGroupId: filter.classGroupId } }
        : {}),
  };
  const [enrolments, total] = await Promise.all([
    prisma.studentEnrollment.findMany({
      where,
      take: CLEARANCE_LIST_MAX,
      orderBy: [
        { className: "asc" },
        { arm: "asc" },
        { student: { lastName: "asc" } },
        { student: { firstName: "asc" } },
        { student: { id: "asc" } },
      ],
      select: {
        classArm: { select: { name: true, isDefault: true, classGroup: { select: { name: true } } } },
        className: true,
        student: { select: { id: true, firstName: true, middleName: true, lastName: true, admissionNo: true } },
      },
    }),
    prisma.studentEnrollment.count({ where }),
  ]);
  const ids = enrolments.map((e) => e.student.id);
  const [marks, invoices] = await Promise.all([
    prisma.feeClearance.findMany({ where: { branchId, periodId, studentId: { in: ids } }, select: { studentId: true, note: true } }),
    prisma.invoice.findMany({ where: { branchId, periodId, studentId: { in: ids } }, select: { studentId: true, status: true } }),
  ]);
  const mark = new Map(marks.map((m) => [m.studentId, m.note]));
  const invoice = new Map(invoices.map((i) => [i.studentId, i.status]));
  const rows: ClearanceRow[] = enrolments.map((e) => ({
    studentId: e.student.id,
    name: [e.student.firstName, e.student.middleName, e.student.lastName].filter(Boolean).join(" "),
    admissionNo: e.student.admissionNo,
    className: e.classArm ? classLabel(e.classArm.classGroup.name, e.classArm) : e.className,
    cleared: mark.has(e.student.id),
    note: mark.get(e.student.id) ?? null,
    invoice: hintOf(invoice.get(e.student.id)),
  }));
  const clearedAll = await prisma.feeClearance.count({ where: { branchId, periodId, student: { enrollments: { some: where } } } });
  return { term: `${period.label} ${period.session.label}`, rows, total, cleared: clearedAll, truncated: total > rows.length };
}

/// Mark (or unmark) pupils as cleared for a term, in one transaction with one audit entry. Every pupil must be a live pupil of THIS branch, so a pupil of another branch cannot be marked by naming it.
/// Marking a pupil already marked keeps the first mark (and who made it); unmarking one not marked changes nothing.
export async function setCleared(
  actorUserId: string,
  branchId: string,
  periodId: string,
  studentIds: readonly string[],
  cleared: boolean,
  note: string | null,
): Promise<{ changed: number }> {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0 || ids.length > CLEARANCE_BATCH_MAX)
    throw new FinanceError(`Choose between 1 and ${CLEARANCE_BATCH_MAX} pupils.`, "VALIDATION");
  await periodOf(branchId, periodId);
  const live = await prisma.studentRecord.count({ where: { branchId, id: { in: ids }, ...LIVE_PUPIL } });
  if (live !== ids.length) throw new FinanceError("One of those pupils is not a pupil of this branch.", "NOT_FOUND");
  return prisma.$transaction(async (tx) => {
    let changed: number;
    if (cleared) {
      changed = (
        await tx.feeClearance.createMany({
          data: ids.map((studentId) => ({ branchId, periodId, studentId, clearedByUserId: actorUserId, note })),
          skipDuplicates: true,
        })
      ).count;
    } else {
      changed = (await tx.feeClearance.deleteMany({ where: { branchId, periodId, studentId: { in: ids } } })).count;
    }
    if (changed > 0)
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: cleared ? "FEE_CLEARANCE_MARKED" : "FEE_CLEARANCE_REMOVED",
          targetType: "Branch",
          targetId: branchId,
          afterValue: { periodId, asked: ids.length, changed, studentIds: ids.slice(0, 50) },
          reason: note,
        },
      });
    return { changed };
  });
}
