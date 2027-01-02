import { InvoiceStatus, ResultStatus, Role, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { approverScope, hasAnyScope, type ApproverScope } from "@/lib/academics/approver-scope";
import { reviewQueue as departmentQueue } from "@/lib/academics/department-review";
import { usesHeadReview } from "@/lib/academics/head-review-setting";
import { classSchoolDays, isoWeekday } from "@/lib/academics/school-days-rules";
import { schoolDaysOf } from "@/lib/academics/school-days-setting";
import { resultsFigures } from "@/lib/academics/results-figures";
import { branchesToday, myTeaching, pupilsByArm, termNow, todayText, type StaffBranch } from "@/lib/academics/staff-overview";
import { listPending } from "@/lib/academics/subject-catalog-pending";
import { listAvailableAttendanceArms } from "@/lib/attendance/access";
import { adminScope, isSuperAdmin, mayAdminister } from "@/lib/auth/branch-access";
import { pendingFor } from "@/lib/auth/email-change-approval";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { formatNaira } from "@/lib/finance/format";
import { branchTotals } from "@/lib/finance/stats-service";
import { waitingSuggestions } from "@/lib/guardians/suggestions";
import { canSelfApproveResults } from "@/lib/settings/approvals";
import { CURRENT_PLACE } from "@/lib/students/visibility";

// What is waiting for one member of staff (task 0199): read only, only what they may act on, only in their own branches. Every count follows the rule of the screen its line opens, so
// the overview never says there is something to do that the screen then refuses or does not show.

export type AttentionKind =
  | "register"
  | "results-review"
  | "department-review"
  | "results-publish"
  | "guardian-suggestions"
  | "email-changes"
  | "catalogue-subjects"
  | "marks"
  | "overdue-invoices";

export type AttentionItem = {
  key: string;
  kind: AttentionKind;
  count: number;
  branchId?: string;
  branch?: string;
  title: string;
  why: string;
  cta: string;
  href: string;
};

/// Today's registers first (they cannot wait), then what others are waiting on this person to decide, then marks, then money.
const RANK: Record<AttentionKind, number> = {
  register: 0,
  "results-review": 1,
  "department-review": 2,
  "results-publish": 3,
  "guardian-suggestions": 4,
  "email-changes": 5,
  "catalogue-subjects": 6,
  marks: 7,
  "overdue-invoices": 8,
};

const STAFF_ROLES: readonly Role[] = [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF];
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

type Branch = { id: string; name: string; admin: boolean; role: Role };
type Term = { id: string } | null;

/// The branches this person works in: those they administer (a superadmin: all) and those they hold a staff role in.
async function branchesOf(userId: string): Promise<Branch[]> {
  const scope = await adminScope(userId);
  const memberships = await prisma.membership.findMany({
    where: { userId, deactivatedAt: null, role: { in: [...STAFF_ROLES] } },
    select: { branchId: true, role: true },
  });
  const held = new Map(memberships.map((m) => [m.branchId, m.role]));
  const ids = [...new Set([...scope.branchIds, ...held.keys()])];
  const rows = await prisma.branch.findMany({
    where: scope.superAdmin ? {} : { id: { in: ids } },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  return rows.map((b) => {
    const admin = mayAdminister(scope, b.id);
    return { ...b, admin, role: admin ? Role.ADMIN : held.get(b.id)! };
  });
}

/// Inside the term's dates and outside a recorded break (a public holiday counts when it is recorded as a break). The day of the week is each class's own matter (task 0200).
async function schoolIsOpen(branchId: string, periodId: string, today: string): Promise<boolean> {
  const day = asDate(today);
  const [inTerm, onBreak] = await Promise.all([
    prisma.academicPeriod.count({ where: { id: periodId, startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }] } }),
    prisma.academicBreak.count({ where: { branchId, archivedAt: null, startDate: { lte: day }, endDate: { gte: day } } }),
  ]);
  return inTerm > 0 && onBreak === 0;
}

/// The classes whose register this person keeps that are held today, have pupils and have no attendance row dated today.
async function registersNotTaken(userId: string, branch: Branch, today: string): Promise<string[]> {
  const kept = branch.admin ? null : (await listAvailableAttendanceArms(branch.id, userId)).map((a) => a.id);
  const [branchDays, arms] = await Promise.all([
    schoolDaysOf(branch.id),
    prisma.classArm.findMany({
      where: { branchId: branch.id, archivedAt: null, classGroup: { archivedAt: null }, ...(kept ? { id: { in: kept } } : {}) },
      select: { id: true, classGroup: { select: { schoolDays: true } } },
    }),
  ]);
  const weekday = isoWeekday(today);
  const armIds = arms.filter((a) => classSchoolDays(a.classGroup.schoolDays, branchDays).includes(weekday)).map((a) => a.id);
  if (armIds.length === 0) return [];
  const [pupils, taken] = await Promise.all([
    pupilsByArm(armIds),
    prisma.studentEnrollment.findMany({
      where: {
        ...CURRENT_PLACE,
        classArmId: { in: armIds },
        student: { ...LIVE_PUPIL, attendanceRecords: { some: { date: asDate(today) } } },
      },
      select: { classArmId: true },
      distinct: ["classArmId"],
    }),
  ]);
  const done = new Set(taken.map((t) => t.classArmId));
  return armIds.filter((id) => (pupils.get(id) ?? 0) > 0 && !done.has(id));
}

/// Class and subject sheets of the term with results in this status.
const sheets = async (where: Prisma.ResultWhereInput): Promise<number> =>
  (await prisma.result.groupBy({ by: ["classArmId", "subjectId"], where })).length;

/// The submitted sheets this person could approve now: within an approver's classes, not still waiting for a head of department, and not their own unless they may approve their own.
async function sheetsToApprove(userId: string, branch: Branch, periodId: string, approver: ApproverScope | null): Promise<number> {
  const rules: Prisma.ResultWhereInput[] = [];
  if (approver && !approver.general) rules.push({ classArmId: { in: [...approver.armIds] } });
  if (await usesHeadReview(branch.id)) rules.push({ OR: [{ subject: { departmentId: null } }, { departmentReview: { isNot: null } }] });
  const own = await canSelfApproveResults(userId, branch.id, await isSuperAdmin(userId));
  if (!own.allowed)
    rules.push({ enteredByUserId: { not: userId } }, { OR: [{ submittedByUserId: null }, { submittedByUserId: { not: userId } }] });
  return sheets({ branchId: branch.id, periodId, status: ResultStatus.SUBMITTED, student: LIVE_PUPIL, AND: rules });
}

async function resultLines(userId: string, branch: Branch, term: Term): Promise<AttentionItem[]> {
  if (!term) return [];
  const at = { branchId: branch.id, branch: branch.name };
  const out: AttentionItem[] = [];
  const approver = branch.admin ? null : await approverScope(branch.id, userId);
  if (branch.admin || (approver && hasAnyScope(approver))) {
    const count = await sheetsToApprove(userId, branch, term.id, approver);
    if (count > 0)
      out.push({
        ...at,
        key: `${branch.id}-results-review`,
        kind: "results-review",
        count,
        title: `${plural(count, "result sheet", "result sheets")} waiting for approval`,
        why: "Submitted and not yet approved.",
        cta: "Review",
        href: `/results?tab=review&branch=${branch.id}`,
      });
  }
  if (branch.admin) {
    const count = await sheets({ branchId: branch.id, periodId: term.id, status: ResultStatus.APPROVED, student: LIVE_PUPIL });
    if (count > 0)
      out.push({
        ...at,
        key: `${branch.id}-results-publish`,
        kind: "results-publish",
        count,
        title: `${plural(count, "approved result sheet", "approved result sheets")} not published`,
        why: "Families see results only once they are published.",
        cta: "Publish",
        href: `/results?tab=review&branch=${branch.id}`,
      });
  } else {
    const count = (await departmentQueue(userId, branch.role, branch.id, term.id)).filter((g) => g.waiting.length > 0).length;
    if (count > 0)
      out.push({
        ...at,
        key: `${branch.id}-department-review`,
        kind: "department-review",
        count,
        title: `${plural(count, "result sheet", "result sheets")} waiting for your department review`,
        why: "They can be approved once a head of department has reviewed them.",
        cta: "Review",
        href: `/results?tab=department&branch=${branch.id}`,
      });
  }
  return out;
}

function marksLine(branch: Branch, entered: number, expected: number): AttentionItem[] {
  const count = expected - entered;
  if (count <= 0) return [];
  return [
    {
      key: `${branch.id}-marks`,
      kind: "marks",
      count,
      branchId: branch.id,
      branch: branch.name,
      title: `${plural(count, "mark", "marks")} still to enter`,
      why: `${entered} of ${expected} entered ${branch.admin ? "this term" : "in your subjects this term"}.`,
      cta: "Enter marks",
      href: `/results?tab=enter&branch=${branch.id}`,
    },
  ];
}

/// An administrator is counted the whole branch, as the Results page counts it; anyone else their own classes and subjects, as the overview already does.
async function marksLines(userId: string, branches: readonly Branch[]): Promise<AttentionItem[]> {
  const administered = await Promise.all(
    branches
      .filter((b) => b.admin)
      .map(async (b) => {
        const { marks } = await resultsFigures(userId, Role.ADMIN, b.id);
        return marks ? marksLine(b, marks.entered, marks.expected) : [];
      }),
  );
  const others = branches.filter((b) => !b.admin);
  const staff: StaffBranch[] = others.map((b) => ({ branchId: b.id, branchName: b.name, role: b.role }));
  const teaching = staff.length > 0 ? await myTeaching(userId, staff, await branchesToday(userId, staff)) : null;
  const own = others.map((b) => {
    const mine = (teaching?.classes ?? []).filter((c) => c.branchId === b.id && c.marks);
    return marksLine(
      b,
      mine.reduce((n, c) => n + c.marks!.entered, 0),
      mine.reduce((n, c) => n + c.marks!.expected, 0),
    );
  });
  return [...administered, ...own].flat();
}

async function overdueLine(branch: Branch, now: Date): Promise<AttentionItem[]> {
  // The same day and the same statuses as the Finance screen's ageing: the due day itself is not late.
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const count = await prisma.invoice.count({
    where: { branchId: branch.id, status: { in: [InvoiceStatus.UNPAID, InvoiceStatus.PARTIALLY_PAID] }, dueDate: { lt: today } },
  });
  if (count === 0) return [];
  const { ageing } = await branchTotals(branch.id, null, now);
  return [
    {
      key: `${branch.id}-overdue`,
      kind: "overdue-invoices",
      count,
      branchId: branch.id,
      branch: branch.name,
      title: `${plural(count, "invoice", "invoices")} overdue`,
      why: `${formatNaira((ageing.d1to30 + ageing.d31to60 + ageing.d61plus) / 100)} still owed past the due date.`,
      cta: "See fees",
      href: `/finance?branch=${branch.id}`,
    },
  ];
}

async function branchLines(userId: string, branch: Branch, now: Date): Promise<AttentionItem[]> {
  const today = todayText(now);
  const { term } = await termNow(branch.id, today);
  const arms = term && (await schoolIsOpen(branch.id, term.id, today)) ? await registersNotTaken(userId, branch, today) : [];
  const register: AttentionItem[] =
    arms.length === 0
      ? []
      : [
          {
            key: `${branch.id}-register`,
            kind: "register",
            count: arms.length,
            branchId: branch.id,
            branch: branch.name,
            title: `${plural(arms.length, "class", "classes")} without a register today`,
            why: "Mark who is in school today.",
            cta: "Take register",
            href: `/attendance?branch=${branch.id}${arms.length === 1 ? `&arm=${arms[0]}` : ""}`,
          },
        ];
  const [results, overdue] = await Promise.all([resultLines(userId, branch, term), branch.admin ? overdueLine(branch, now) : []]);
  return [...register, ...results, ...overdue];
}

/// The lines that are not one branch's: requests from people, and the school's subject catalogue.
async function requestLines(userId: string): Promise<AttentionItem[]> {
  const scope = await adminScope(userId);
  if (!scope.superAdmin && scope.branchIds.length === 0) return [];
  const [suggestions, emails, subjects] = await Promise.all([
    waitingSuggestions(scope),
    pendingFor(userId).then((list) => list.length),
    scope.superAdmin ? listPending().then((list) => list.length) : 0,
  ]);
  const out: AttentionItem[] = [];
  if (suggestions > 0)
    out.push({
      key: "guardian-suggestions",
      kind: "guardian-suggestions",
      count: suggestions,
      title: `${plural(suggestions, "guardian suggestion", "guardian suggestions")} waiting`,
      why: "From class teachers. Approve or decline each.",
      cta: "Decide",
      href: "/approvals?tab=suggestions",
    });
  if (emails > 0)
    out.push({
      key: "email-changes",
      kind: "email-changes",
      count: emails,
      title: `${plural(emails, "email change", "email changes")} waiting for approval`,
      why: "The old address stays until you decide.",
      cta: "Decide",
      href: "/approvals?tab=email",
    });
  if (subjects > 0)
    out.push({
      key: "catalogue-subjects",
      kind: "catalogue-subjects",
      count: subjects,
      title: `${plural(subjects, "new subject", "new subjects")} waiting for approval`,
      why: "Added in a branch. Approve each into the catalogue with its code, or reject it.",
      cta: "Review",
      href: "/academics?tab=catalogue",
    });
  return out;
}

export async function needsAttention(userId: string, now: Date = new Date()): Promise<AttentionItem[]> {
  const branches = await branchesOf(userId);
  if (branches.length === 0) return [];
  const lines = (
    await Promise.all([...branches.map((branch) => branchLines(userId, branch, now)), marksLines(userId, branches), requestLines(userId)])
  ).flat();
  const order = new Map(branches.map((b, i) => [b.id, i]));
  return lines.sort((a, b) => RANK[a.kind] - RANK[b.kind] || (order.get(a.branchId ?? "") ?? 0) - (order.get(b.branchId ?? "") ?? 0));
}
