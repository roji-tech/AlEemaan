import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { photoOf, photosAvailable } from "@/lib/photos/service";
import { PhotoEditor } from "@/components/photos/PhotoEditor";
import { MySignature } from "@/components/signatures/MySignature";
import { signingRecords } from "@/lib/signatures/service";
import { initialsOf } from "@/components/shell/nav";
import { Avatar } from "@/components/ui/Avatar";
import { requirePageSession } from "@/lib/auth/page-session";
import { ROLE_LABELS } from "@/lib/roles";
import { PageHeader } from "@/components/shell/PageHeader";
import { ChangeEmailPanel } from "@/components/auth/ChangeEmailPanel";
import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";
import { ProfileDetails } from "@/components/auth/ProfileDetails";
import { SessionsPanel } from "@/components/auth/SessionsPanel";
import { TwoStepPanel } from "@/components/auth/TwoStepPanel";
import { mfaConfigured } from "@/lib/auth/mfa/secret-box";
import { getMfaStatus } from "@/lib/auth/mfa/service";
import { twoStepOwed } from "@/lib/auth/admin-two-step";
import { Alert } from "@/components/ui/Alert";
import { Card } from "@/components/ui/Card";
import { openRequestFor, requiredLevelFor } from "@/lib/auth/email-change-approval";

export const metadata: Metadata = { title: "Account" };
export const dynamic = "force-dynamic";

// "Profile" in the account menu leads here. It shows what the system knows about the signed-in person and lets
// them change it: the Profile card (editable name), Email address (§0.5.E), Password (§0.5.C), Two-step
// verification (§0.5.D) and Active sessions (§0.5.E).
export default async function AccountPage() {
  const { session, memberships } = await requirePageSession();
  const { name, email } = session.user;
  const mfa = await getMfaStatus(session.userId);
  const held = await twoStepOwed(session.userId);
  const [level, waiting] = await Promise.all([requiredLevelFor(session.userId), openRequestFor(session.userId)]);
  // The person's own staff records, one per branch (task 0143): only branches they are still a member of, as the file page itself requires.
  const records = await prisma.staffRecord.findMany({
    where: { userId: session.userId, archivedAt: null, branchId: { in: memberships.map((m) => m.branchId) } },
    orderBy: { branch: { name: "asc" } },
    select: { id: true, firstName: true, lastName: true, branch: { select: { name: true } } },
  });
  const photos = await Promise.all(records.map((r) => photoOf("staff", r.id)));
  // Where this person may sign report cards (task 0146).
  const signing = photosAvailable() ? await signingRecords(session.userId) : [];

  return (
    <div className="space-y-8">
      <PageHeader title="Account" description="Your profile and where you belong." />

      {held && (
        <Alert variant="warning">
          Set up two-step verification to continue. Your school requires it for administrators.{" "}
          <a href="#two-step" className="inline-flex min-h-11 items-center font-semibold underline">
            Set it up below
          </a>
        </Alert>
      )}

      <Card>
        <h2 className="text-lg font-semibold text-fg">Profile</h2>
        <ProfileDetails name={name} email={email} />
      </Card>

      <Card>
        <h2 className="text-lg font-semibold text-fg">Your access</h2>
        {memberships.length === 0 ? (
          <p className="mt-2 text-sm text-fg-muted">You aren&apos;t a member of any branch yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {memberships.map((m) => (
              <li key={m.branchId} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <span className="min-w-0 truncate text-sm font-medium text-fg">{m.branchName}</span>
                <span className="shrink-0 text-sm text-fg-muted">{ROLE_LABELS[m.role]}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {records.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold text-fg">My staff file</h2>
          <p className="mt-1 text-sm text-fg-muted">Your details as the school holds them, and your photo (optional).</p>
          <ul className="mt-3 flex flex-wrap gap-4">
            {records.map((r, i) => (
              <li key={r.id} className="flex items-center gap-3">
                {photosAvailable() ? (
                  <PhotoEditor
                    name={`${r.firstName} ${r.lastName}`}
                    initials={initialsOf(`${r.firstName} ${r.lastName}`, null)}
                    photo={photos[i]}
                    endpoint={`/api/v1/staff/${r.id}/photo`}
                    size="lg"
                  />
                ) : (
                  <Avatar initials={initialsOf(`${r.firstName} ${r.lastName}`, null)} src={photos[i]} size="lg" />
                )}
                <Link
                  href={`/staff/${r.id}`}
                  prefetch={false}
                  className="inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Open my file{records.length > 1 ? ` (${r.branch?.name})` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {signing.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold text-fg">My signature for report cards</h2>
          <p className="mt-1 text-sm text-fg-muted">Optional. Only you can upload it.</p>
          <MySignature records={signing} />
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold text-fg">Email address</h2>
        <p className="mt-1 text-sm text-fg-muted">It&apos;s what you sign in with, and where password reset links go.</p>
        <ChangeEmailPanel
          email={email}
          needsApproval={level !== "NONE"}
          waiting={waiting ? { newEmail: waiting.newEmail, since: waiting.createdAt.toISOString() } : null}
        />
      </Card>

      <Card>
        <h2 className="text-lg font-semibold text-fg">Password</h2>
        <p className="mt-1 text-sm text-fg-muted">Changing it signs you out of every other device.</p>
        <ChangePasswordForm />
      </Card>

      <Card>
        <h2 id="two-step" className="text-lg font-semibold text-fg">
          Two-step verification
        </h2>
        <p className="mt-1 text-sm text-fg-muted">Protect your account with a code from an authenticator app, as well as your password.</p>
        <TwoStepPanel available={mfaConfigured()} enabled={mfa.enabled} recoveryCodesRemaining={mfa.recoveryCodesRemaining} />
      </Card>

      <Card>
        <h2 className="text-lg font-semibold text-fg">Active sessions</h2>
        <p className="mt-1 text-sm text-fg-muted">
          Where you&apos;re signed in. If you don&apos;t recognise one, sign it out and change your password.
        </p>
        <SessionsPanel />
      </Card>
    </div>
  );
}
