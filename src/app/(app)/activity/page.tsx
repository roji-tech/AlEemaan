import type { Metadata } from "next";
import Link from "next/link";
import { requirePageSession } from "@/lib/auth/page-session";
import { PageHeader } from "@/components/shell/PageHeader";
import { ActivityView } from "@/components/activity/ActivityView";
import { resolveSchoolTimeZone } from "@/lib/question-bank/school-day";

export const metadata: Metadata = { title: "Activity log" };
export const dynamic = "force-dynamic";

// The activity log (task 0197): what the app already records of who changed what, on a screen. Superadmins only; the API behind it says the same.
export default async function ActivityPage() {
  const { isSuperAdmin } = await requirePageSession();

  if (!isSuperAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Activity log" />
        <div role="alert" className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-7">
          <h2 className="text-lg font-semibold text-fg">You don&apos;t have access to this page</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">Only superadmins can read the activity log.</p>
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

  return (
    <div className="space-y-6">
      <PageHeader title="Activity log" description="Who changed what, and when. Changes to marks are in each result's own history." />
      <ActivityView timeZone={resolveSchoolTimeZone()} />
    </div>
  );
}
