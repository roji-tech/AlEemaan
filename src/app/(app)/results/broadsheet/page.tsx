import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePageSession } from "@/lib/auth/page-session";
import { adminScope, branchIdsFor, mayAdminister } from "@/lib/auth/branch-access";
import { PageHeader } from "@/components/shell/PageHeader";
import { BroadsheetFullPage } from "@/components/results/BroadsheetFullPage";

export const metadata: Metadata = { title: "Combined Result (Broadsheet)" };
export const dynamic = "force-dynamic";

export default async function BroadsheetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { session } = await requirePageSession();
  const query = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

  const visible = await branchIdsFor(session.userId);
  const scope = await adminScope(session.userId);
  const branches = await prisma.branch.findMany({
    where: visible === "all" ? {} : { id: { in: visible } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  const branchChoices = branches.map((b) => ({
    id: b.id,
    name: b.name,
    canEdit: mayAdminister(scope, b.id),
  }));
  const requestedBranch = one(query.branch);
  const initialBranch = branchChoices.find((b) => b.id === requestedBranch)?.id ?? branchChoices[0]?.id;

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <PageHeader
          title="Combined Result (Broadsheet)"
          description="Class-wide summary of pupil marks, totals, percentages, grades, and positions across subjects."
          actions={
            <Link
              href="/results"
              className="inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-surface px-4 py-2 text-sm font-semibold text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Back to Results
            </Link>
          }
        />
      </div>

      {branchChoices.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-fg-muted">
          You don&apos;t belong to a branch with staff access yet.
        </p>
      ) : (
        <BroadsheetFullPage
          branches={branchChoices}
          initialBranchId={initialBranch ?? branchChoices[0].id}
          initialSessionId={one(query.session)}
          initialPeriodId={one(query.period)}
          initialArmId={one(query.arm)}
        />
      )}
    </div>
  );
}
