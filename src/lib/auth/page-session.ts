import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ROLE_LABELS } from "@/lib/roles";
import { loadPageOverrides } from "@/lib/shell-pages";
import { getUserMemberships } from "./memberships";
import { twoStepOwed } from "./admin-two-step";
import { lookupSession } from "./session";
import { RETURN_TO_HEADER, loginPathFor } from "./return-to";

/// Most senior first: the role shown under a person's name when they hold several.
const ROLE_PRECEDENCE: readonly Role[] = [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF, Role.PARENT, Role.STUDENT];

/// The session guard for PAGES (the API's is `withAuth`). Not signed in → /login. Wrapped in React's
/// `cache`, so the layout that draws the shell and the page inside it ask in the same request and
/// the database is hit once. **Every page must call `requirePageSession` (below) itself**: a layout doesn't
/// re-render on a client-side navigation between its pages, so it is display, never the guard.
///
/// `session.user.pages` is what the shell is told to show or hide for this person on top of their role.
///
/// `isAdmin` follows the API's rule (`withAuth({ roles: [ADMIN] })`): the person administers at least one branch (an ADMIN membership) or is
/// a superadmin. `isSuperAdmin` is school-wide authority (branches, school settings, other administrators); see ADR 0012 and the
/// branch-administrator design. Both are display and routing; the API behind every page enforces the real rule.
export const readPageSession = cache(async () => {
  const session = await lookupSession();
  // A student or parent whose branch has switched their sign-in off (task 0091): to sign-in with the reason, not back to the page they were on (they could not stay on it).
  if (session === "closed") redirect("/login?closed=1");
  // Signed out (the session ended, or never was): to sign-in, remembering the page so signing in brings the person back to it.
  if (!session) redirect(loginPathFor((await headers()).get(RETURN_TO_HEADER)));

  const [memberships, user] = await Promise.all([
    getUserMemberships(session.userId),
    prisma.user.findUnique({ where: { id: session.userId }, select: { isSuperAdmin: true } }),
  ]);
  const primary = ROLE_PRECEDENCE.find((role) => memberships.some((m) => m.role === role));

  // A superadmin counts only while they hold an active membership (as in the API); a person with none has no role and no access here.
  const isSuperAdmin = Boolean(user?.isSuperAdmin) && memberships.length > 0;
  const isAdmin = primary === Role.ADMIN || isSuperAdmin;

  // `session.user.pages`: the pages shown or hidden for this person on top of their role (display only; see `lib/shell-pages.ts`). Here and not in `getSession`, so only pages ask.
  const pages = await loadPageOverrides({ userId: session.userId, memberships, isAdmin });

  return {
    session: { ...session, user: { ...session.user, pages } },
    memberships,
    isAdmin,
    isSuperAdmin,
    roleLabel: primary ? ROLE_LABELS[primary] : "No role yet",
  };
});

/// What every signed-in PAGE calls. Task 0197: an administrator who still has to set up two-step verification has the Account page and nothing else. The proxy says which
/// page this is; a request it did not see (one marked as a prefetch) is held as well. The shell's LAYOUT uses `readPageSession`: a layout that sends someone to a page
/// inside itself is replayed by the browser's router for ever, and the screen stays blank.
export const requirePageSession = cache(async () => {
  const page = await readPageSession();
  const path = (await headers()).get(RETURN_TO_HEADER);
  if (!/^\/account(\?|$)/.test(path ?? "") && (await twoStepOwed(page.session.userId))) redirect("/account?setup=two-step");
  return page;
});
