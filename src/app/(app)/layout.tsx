import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { prisma } from "@/lib/db";
import { BulkJobsProvider } from "@/components/bulk/BulkJobs";
import { BranchMemoryProvider } from "@/components/ui/BranchMemory";
import { AppShell } from "@/components/shell/AppShell";
import { SECTIONS } from "@/components/shell/nav";
import { TermEndingNotice } from "@/components/shell/TermEndingNotice";
import { termsEndingSoon } from "@/lib/academics/term-ending";
import { readPageSession } from "@/lib/auth/page-session";
import { ownPhoto } from "@/lib/photos/service";
import { staffKindsOf } from "@/lib/shell-pages";
import { SIDEBAR_COOKIE, SIDEBAR_SECTIONS_COOKIE, parseFoldedSections, parseSidebarCollapsed } from "@/lib/shell-prefs";
import { NameOrderProvider } from "@/components/names/Names";
import { nameOrder } from "@/lib/names/arabic-first";

/// Every signed-in page lives in this route group and so inside the shell. The layout only DISPLAYS
/// who is signed in — a layout isn't re-rendered when someone navigates between the pages it wraps,
/// so each page calls `requirePageSession()` itself (what both read is cached per request, so that costs
/// nothing extra). The sidebar's two remembered choices are cookies read here, like the theme, so the
/// first paint already has the right width and the right folded sections.
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { session, memberships, roleLabel, isAdmin, isSuperAdmin } = await readPageSession();
  const { isTeacher, isStaff } = staffKindsOf(memberships);
  const jar = await cookies();
  // The branch this person last chose (task 0127): theirs, on every browser.
  const remembered =
    (await prisma.user.findUnique({ where: { id: session.userId }, select: { lastBranchId: true } }))?.lastBranchId ?? null;
  const photo = await ownPhoto(session.userId);
  const ending = await termsEndingSoon(session.userId);
  const names = await nameOrder();

  return (
    <NameOrderProvider order={names}>
      <BulkJobsProvider>
        <BranchMemoryProvider initial={remembered}>
          <AppShell
            user={{
              name: session.user.name,
              email: session.user.email,
              photo,
              roleLabel,
              isAdmin,
              isSuperAdmin,
              isTeacher,
              isStaff,
              pages: session.user.pages,
            }}
            sidebarCollapsed={parseSidebarCollapsed(jar.get(SIDEBAR_COOKIE)?.value)}
            foldedSections={parseFoldedSections(
              jar.get(SIDEBAR_SECTIONS_COOKIE)?.value,
              SECTIONS.map((section) => section.id),
            )}
            banner={ending.terms.length > 0 ? <TermEndingNotice terms={ending.terms} nameBranches={ending.nameBranches} /> : null}
          >
            {children}
          </AppShell>
        </BranchMemoryProvider>
      </BulkJobsProvider>
    </NameOrderProvider>
  );
}
