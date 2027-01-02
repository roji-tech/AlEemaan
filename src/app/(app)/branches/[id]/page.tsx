import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePageSession } from "@/lib/auth/page-session";
import { PageHeader } from "@/components/shell/PageHeader";
import { isPlausibleId } from "@/lib/members/http";
import { branchHoldings } from "@/lib/branches/holdings";
import { BranchDetailView } from "./BranchDetailView";
import { BranchFigures } from "@/components/branches/BranchFigures";
import { branchFigures } from "@/lib/branches/figures";

export const metadata: Metadata = { title: "Branch" };
export const dynamic = "force-dynamic";

// One branch (superadmin only, like the list): its name and code, who and what it holds, and the two things that change it. Nothing is fetched for anyone else.
export default async function BranchPage({ params }: { params: Promise<{ id: string }> }) {
  const { isSuperAdmin } = await requirePageSession();
  if (!isSuperAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Branch" />
        <div role="alert" className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-7">
          <h2 className="text-lg font-semibold text-fg">You don&apos;t have access to this page</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
            Only superadmins can view and manage branches. If you think you should have access, ask your school administrator.
          </p>
          <Link
            href="/dashboard"
            className="mt-2 inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-brand-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Back to overview
          </Link>
        </div>
      </div>
    );
  }
  const { id } = await params;
  const branch = isPlausibleId(id)
    ? await prisma.branch.findUnique({
        where: { id },
        select: { id: true, name: true, code: true, arabicText: true, arabicLeads: true, createdAt: true },
      })
    : null;
  // A sentence of this page's own (with the way back to All branches) and not the general not-found page. A malformed id
  // and an unknown one get the same words.
  if (!branch) {
    return (
      <div className="space-y-4">
        <PageHeader title="Branch" />
        <p role="alert" className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-fg-muted">
          We could not find that branch.
        </p>
        <Link href="/branches" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-fg hover:underline">
          <span aria-hidden="true">←</span>
          All branches
        </Link>
      </div>
    );
  }
  const [holdings, branches, figures, memberships] = await Promise.all([
    branchHoldings(prisma, id),
    prisma.branch.count(),
    branchFigures(id),
    // Everyone with a place in this branch, deactivated people included (marked as such). Capped: a branch has hundreds of people at most, and the Users page is the tool for more.
    prisma.membership.findMany({
      where: { branchId: id },
      orderBy: [{ user: { name: "asc" } }, { createdAt: "asc" }],
      take: 500,
      select: { id: true, role: true, deactivatedAt: true, standing: true, user: { select: { name: true, email: true } } },
    }),
  ]);
  return (
    <BranchDetailView
      branch={{ ...branch, createdAt: branch.createdAt.toISOString() }}
      figures={<BranchFigures figures={figures} />}
      holdings={holdings}
      onlyBranch={branches <= 1}
      people={memberships.map((m) => ({
        id: m.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        status:
          m.deactivatedAt === null
            ? "active"
            : m.standing === "SUSPENDED"
              ? "suspended"
              : m.standing === "TERMINATED"
                ? "terminated"
                : "deactivated",
      }))}
    />
  );
}
