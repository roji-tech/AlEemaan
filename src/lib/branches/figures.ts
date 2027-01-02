import { prisma } from "@/lib/db";
import { LIVE_PUPIL, LIVE_STAFF } from "@/lib/drafts/live";
import { branchTotals } from "@/lib/finance/stats-service";
import { attendanceDays, byClassOrder, type AttendanceDay, type Count } from "./figures-rules";

// What the branch page counts (task 0201). Every query is of the one branch; the page itself is for superadmins only.

export type BranchFiguresData = {
  pupils: number;
  staff: number;
  classes: number;
  subjects: number;
  guardians: number;
  accounts: number;
  /// Null when the branch has no current session.
  pupilsByClass: Count[] | null;
  pupilsByGender: Count[];
  staffByKind: Count[];
  attendance: AttendanceDay[];
  /// Money in kobo, over every term.
  fees: { invoices: number; invoiced: number; collected: number; outstanding: number; overdue: number; ratePercent: number };
};

/// A roll is kept for each school day: this far back is enough to hold the last fourteen, holidays included.
const ROLL_LOOKBACK_DAYS = 120;

export async function branchFigures(branchId: string, now: Date = new Date()): Promise<BranchFiguresData> {
  const since = new Date(now.getTime() - ROLL_LOOKBACK_DAYS * 86_400_000);
  const [genders, kinds, classes, subjects, guardians, accounts, session, groups, roll, money] = await Promise.all([
    prisma.studentRecord.groupBy({ by: ["gender"], where: { branchId, ...LIVE_PUPIL }, _count: { _all: true } }),
    prisma.staffRecord.groupBy({ by: ["category"], where: { branchId, ...LIVE_STAFF }, _count: { _all: true } }),
    prisma.classGroup.count({ where: { branchId, archivedAt: null } }),
    prisma.subject.count({ where: { branchId, archivedAt: null } }),
    prisma.studentGuardian.findMany({
      where: { branchId, student: LIVE_PUPIL, guardian: { archivedAt: null } },
      distinct: ["guardianId"],
      select: { guardianId: true },
    }),
    prisma.membership.count({ where: { branchId, deactivatedAt: null } }),
    prisma.academicSession.findFirst({
      where: { branchId, status: "ACTIVE", archivedAt: null },
      orderBy: { startDate: "desc" },
      select: { id: true },
    }),
    prisma.classGroup.findMany({
      where: { branchId, archivedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { name: true },
    }),
    prisma.attendanceRecord.groupBy({
      by: ["date", "status"],
      where: { branchId, date: { gte: since, lte: now } },
      _count: { _all: true },
    }),
    branchTotals(branchId, null, now),
  ]);
  const placed = session
    ? await prisma.studentEnrollment.groupBy({
        by: ["className"],
        where: { branchId, sessionId: session.id, status: "ACTIVE", student: LIVE_PUPIL },
        _count: { _all: true },
      })
    : null;

  const count = (rows: { _count: { _all: number } }[]) => rows.reduce((sum, row) => sum + row._count._all, 0);
  const of = <T extends { _count: { _all: number } }>(rows: T[], match: (row: T) => boolean) => count(rows.filter(match));
  const { totals } = money;

  return {
    pupils: count(genders),
    staff: count(kinds),
    classes,
    subjects,
    guardians: guardians.length,
    accounts,
    pupilsByClass:
      placed &&
      byClassOrder(
        placed.map((row) => ({ label: row.className, value: row._count._all })),
        groups.map((group) => group.name),
      ),
    pupilsByGender: [
      { label: "Female", value: of(genders, (row) => row.gender === "FEMALE") },
      { label: "Male", value: of(genders, (row) => row.gender === "MALE") },
    ],
    staffByKind: [
      { label: "Teaching", value: of(kinds, (row) => row.category === "TEACHING") },
      { label: "Non-teaching", value: of(kinds, (row) => row.category === "NON_TEACHING") },
    ],
    attendance: attendanceDays(roll.map((row) => ({ date: row.date, status: row.status, count: row._count._all }))),
    fees: {
      invoices: totals.invoices,
      invoiced: totals.invoicedKobo,
      collected: totals.collectedKobo,
      outstanding: totals.outstandingKobo,
      overdue: totals.overdueKobo,
      ratePercent: totals.ratePercent,
    },
  };
}
