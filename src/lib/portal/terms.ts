import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// Which term an access code is for (task 0186 D1). The term is the one marked current under Academics: a code lasts through the holidays and stops when the school makes the next term
// current. No dates are compared and nothing runs on a timer.

export type Term = { id: string; label: string };

/// The current term of each of these branches (all branches when none are named), with its session: "1st Term 2026/2027". A branch with none is not in the map.
export async function currentTerms(branchIds?: readonly string[], db: Prisma.TransactionClient = prisma): Promise<Map<string, Term>> {
  const rows = await db.academicPeriod.findMany({
    where: { isCurrent: true, archivedAt: null, ...(branchIds ? { branchId: { in: [...new Set(branchIds)] } } : {}) },
    orderBy: { startDate: "asc" },
    select: { id: true, branchId: true, label: true, session: { select: { label: true } } },
  });
  return new Map(rows.map((r) => [r.branchId, { id: r.id, label: `${r.label} ${r.session.label}` }]));
}
