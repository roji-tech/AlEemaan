import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePageSession } from "@/lib/auth/page-session";
import { adminScope } from "@/lib/auth/branch-access";
import { countUnconnectedGuardians } from "@/lib/guardians/service";
import { hasActiveMfa } from "@/lib/auth/mfa/service";
import { PageHeader } from "@/components/shell/PageHeader";
import { UsersPanel } from "@/components/users/UsersPanel";
import { branchAdminMaySuspend } from "@/lib/standing/settings-service";
import { LoginSwitchPanel } from "@/components/settings/LoginSwitchPanel";
import { FamilySecretsPanel } from "@/components/settings/FamilySecretsPanel";
import { switchableBranches } from "@/lib/auth/login-switch";
import { brand } from "@/lib/brand";

export const metadata: Metadata = { title: "Users" };
export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // A link from the top-bar search (task 0113): who to search for.
  const q = (await searchParams).q;
  const { session, isAdmin, isSuperAdmin } = await requirePageSession();

  // The page enforces what the API enforces (the members and invitations routes are for administrators): hiding the nav entry from other roles is
  // a courtesy, this is the check. Nothing about people is fetched or rendered for them.
  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Users" />
        <div role="alert" className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-7">
          <h2 className="text-lg font-semibold text-fg">You don&apos;t have access to this page</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
            Only administrators can view and manage users. If you think you should have access, ask your school administrator.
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

  // The branches the caller may pick: all of them for a superadmin, their own for a branch administrator.
  const scope = await adminScope(session.userId);
  const branches = await prisma.branch.findMany({
    where: scope.superAdmin ? {} : { id: { in: [...scope.branchIds] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });

  // What this person may do about a member's standing in each branch (display only; the API decides): a super admin everything, an administrator suspend and lift while the school
  // allows it, never terminate.
  const standingCan = Object.fromEntries(
    await Promise.all(
      branches.map(
        async (b) => [b.id, { suspend: scope.superAdmin || (await branchAdminMaySuspend(b.id)), remove: scope.superAdmin }] as const,
      ),
    ),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description={`The people who can sign in to ${brand.name}: invite someone, change a role or branch, or deactivate an account.`}
      />
      {/* Student and parent sign-in, per branch (task 0091). A superadmin finds it under Settings; an administrator cannot open Settings, so it is here, where the people who sign in are managed: their own branches only. */}
      {!isSuperAdmin && <LoginSwitchPanel initial={await switchableBranches(scope)} canBulk={false} />}
      {!isSuperAdmin && <FamilySecretsPanel />}
      <UsersPanel
        branches={branches}
        standingCan={standingCan}
        currentUserId={session.userId}
        isSuperAdmin={isSuperAdmin}
        hasMfa={isSuperAdmin && (await hasActiveMfa(session.userId))}
        initialQuery={(Array.isArray(q) ? q[0] : q)?.slice(0, 64)}
        unconnectedGuardians={await countUnconnectedGuardians(scope)}
      />
    </div>
  );
}
