import { prisma } from "@/lib/db";
import { branchIdsFor } from "@/lib/auth/branch-access";
import { NOTICE_DAYS, type EndingTerm } from "@/lib/academics/term-ending-rules";

const DAY_MS = 86_400_000;

/// The current terms (of the active session) ending soon in the branches where this person is staff; a superadmin: every branch. The window is a day wider each way than the notice,
/// so that the viewer's own calendar decides the exact day. `nameBranches`: the person has more than one branch, so a line must say which.
export async function termsEndingSoon(userId: string, now = new Date()): Promise<{ terms: EndingTerm[]; nameBranches: boolean }> {
  const ids = await branchIdsFor(userId);
  if (ids !== "all" && ids.length === 0) return { terms: [], nameBranches: false };
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const rows = await prisma.academicPeriod.findMany({
    where: {
      ...(ids === "all" ? {} : { branchId: { in: ids } }),
      isCurrent: true,
      archivedAt: null,
      endDate: { gte: new Date(today - DAY_MS), lte: new Date(today + (NOTICE_DAYS + 1) * DAY_MS) },
      session: { status: "ACTIVE", archivedAt: null },
    },
    orderBy: [{ endDate: "asc" }, { branch: { name: "asc" } }],
    select: { label: true, endDate: true, branch: { select: { name: true } } },
  });
  if (rows.length === 0) return { terms: [], nameBranches: false };
  const branches = ids === "all" ? await prisma.branch.count() : new Set(ids).size;
  return {
    terms: rows.map((r) => ({ branch: r.branch.name, term: r.label, endDate: r.endDate!.toISOString() })),
    nameBranches: branches > 1,
  };
}
