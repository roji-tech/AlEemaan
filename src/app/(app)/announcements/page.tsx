import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { requirePageSession } from "@/lib/auth/page-session";
import { PageHeader } from "@/components/shell/PageHeader";
import { AnnouncementsPanel } from "@/components/announcements/AnnouncementsPanel";

export const metadata: Metadata = { title: "Announcements & Broadcasts" };
export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  const { session, isSuperAdmin, memberships } = await requirePageSession();
  // Their own branches to read (a superadmin: all); to publish in, only those where they are an administrator or teaching staff (task 0180: that differs per branch).
  const branches = await prisma.branch.findMany({
    where: isSuperAdmin ? {} : { id: { in: memberships.map((m) => m.branchId) } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const publishTo = isSuperAdmin
    ? branches
    : branches.filter((b) => memberships.some((m) => m.branchId === b.id && (m.role === "ADMIN" || m.role === "TEACHING_STAFF")));
  const canCreate = isSuperAdmin || publishTo.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Announcements & Broadcasts"
        description="Stay informed with school-wide alerts, branch updates, and class-specific announcements."
      />
      <AnnouncementsPanel
        branches={branches}
        publishTo={publishTo}
        isSuperAdmin={isSuperAdmin}
        canCreate={canCreate}
        currentUserId={session.userId}
      />
    </div>
  );
}
