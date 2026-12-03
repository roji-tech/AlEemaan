import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { adminScope } from "@/lib/auth/branch-access";
import { switchableBranches } from "@/lib/auth/login-switch";
import { requirePageSession } from "@/lib/auth/page-session";
import { PageHeader } from "@/components/shell/PageHeader";
import { BranchSettingsView } from "./BranchSettingsView";

export const metadata: Metadata = { title: "Branch settings" };
export const dynamic = "force-dynamic";

// What a branch administrator may set for their own branch, in one place (task 0151). It grants nothing: every panel here uses an API that checks the branch itself. A superadmin has
// Settings, which covers every branch.
export default async function BranchSettingsPage() {
  const { session, isAdmin, isSuperAdmin } = await requirePageSession();
  if (isSuperAdmin) redirect("/settings");
  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Branch settings" />
        <div role="alert" className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-7">
          <h2 className="text-lg font-semibold text-fg">You don&apos;t have access to this page</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">Only a branch&apos;s administrator can change its settings.</p>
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
  const scope = await adminScope(session.userId);
  const [branches, loginBranches] = await Promise.all([
    prisma.branch.findMany({ where: { id: { in: [...scope.branchIds] } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    switchableBranches(scope),
  ]);
  return <BranchSettingsView branches={branches} loginBranches={loginBranches} />;
}
