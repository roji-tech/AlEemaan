"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSignOut } from "@/components/auth/useSignOut";
import { Button } from "@/components/ui/Button";
import { ChevronDownIcon, LogOutIcon, MoreIcon, UserIcon, XIcon } from "@/components/ui/icons";
import { InstallApp } from "@/components/pwa/InstallApp";
import { SoonTag } from "./SoonTag";
import { FOCUS_RING, groupNav, initialsOf, isActive, navFor, phoneNav, type PageOverrides } from "./nav";

type MobileNavProps = {
  name: string | null;
  email: string | null;
  roleLabel: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isTeacher: boolean;
  isStaff: boolean;
  pages: PageOverrides;
};

// Five buttons must fit a 320 px screen: each takes the room its word needs, may shrink, and has smaller type and less padding below 400 px.
const TAB =
  "flex min-h-14 w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-[11px] font-medium text-fg-muted transition-colors hover:text-fg aria-[current=page]:bg-brand-tint aria-[current=page]:font-semibold aria-[current=page]:text-brand-fg min-[400px]:px-2 min-[400px]:text-xs";
const SHEET_ROW =
  "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg";

/// Phone navigation (below `lg`): a floating bottom tab bar in place of a hamburger drawer, and
/// a "More" sheet for everything that doesn't fit — grouped under the same section headings as the
/// desktop sidebar (a section of one has no heading), pages that aren't built yet, Profile, and
/// Sign out. The sheet is a native modal `<dialog>`, so the focus trap, Escape, an inert page
/// behind it and focus returning to "More" come from the platform rather than hand-rolled code.
export function MobileNav({ name, email, roleLabel, isAdmin, isSuperAdmin, isTeacher, isStaff, pages }: MobileNavProps) {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The sections the person has folded in this sheet (all open to begin with: nothing is hidden until they choose to).
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const toggleSection = (id: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const { signOut, pending, error } = useSignOut();

  const items = navFor(isAdmin, isSuperAdmin, isTeacher, isStaff, pages);
  const { tabs, more } = phoneNav(items);
  const moreGroups = groupNav(more);
  const soon = items.filter((item) => !item.href);
  const displayName = name?.trim() || email || "Account";

  // Any navigation closes the sheet (closing an already-closed dialog is a no-op).
  useEffect(() => {
    dialogRef.current?.close();
  }, [pathname]);

  return (
    <>
      <nav
        aria-label="Main"
        data-fixed-bottom
        className="fixed inset-x-3 bottom-3 z-30 pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
      >
        <ul className="flex gap-0.5 rounded-2xl border border-line bg-surface p-1 shadow-menu min-[400px]:gap-1 min-[400px]:p-1.5">
          {tabs.map(({ label, href, icon: Icon }) => (
            <li key={label} className="min-w-0 flex-auto">
              <Link href={href!} aria-current={isActive(pathname, href!) ? "page" : undefined} className={`${TAB} ${FOCUS_RING}`}>
                <Icon className="h-5 w-5 shrink-0" />
                <span className="max-w-full truncate">{label}</span>
              </Link>
            </li>
          ))}
          <li className="min-w-0 flex-auto">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              onClick={() => {
                dialogRef.current?.showModal();
                setSheetOpen(true);
              }}
              className={`${TAB} ${FOCUS_RING}`}
            >
              <MoreIcon className="h-5 w-5 shrink-0" />
              <span className="max-w-full truncate">More</span>
            </button>
          </li>
        </ul>
      </nav>

      {/* The <dialog> fills the screen (transparent), so a tap anywhere outside the sheet lands on
          the dialog itself and closes it. */}
      <dialog
        ref={dialogRef}
        aria-labelledby="more-sheet-title"
        onClose={() => setSheetOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-fg backdrop:bg-black/60 open:flex open:flex-col lg:hidden"
      >
        {/* The sheet is at most 80% of the screen tall: a strip of the dimmed page is always left above it (so a tap outside still closes it), and what does not fit scrolls. */}
        <div className="mt-auto max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-3xl border border-b-0 border-line bg-surface px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-menu">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-strong text-sm font-bold text-white"
            >
              {initialsOf(name, email)}
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="more-sheet-title" className="truncate text-base font-semibold text-fg">
                {displayName}
              </h2>
              {name?.trim() && email && <p className="truncate text-xs text-fg-muted">{email}</p>}
              <p className="mt-0.5 text-xs font-medium text-brand-fg">{roleLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg ${FOCUS_RING}`}
            >
              <XIcon className="h-5 w-5" />
              <span className="sr-only">Close</span>
            </button>
          </div>

          <ul className="mt-3 border-t border-line pt-2">
            {moreGroups.map((group, index) => (
              <li
                key={group.section?.id ?? group.items[0].label}
                className={!group.section && index > 0 ? "mt-1 border-t border-line pt-1" : undefined}
              >
                {group.section && (
                  <h3>
                    <button
                      type="button"
                      aria-expanded={!folded.has(group.section.id)}
                      aria-controls={`more-section-${group.section.id}`}
                      onClick={() => toggleSection(group.section!.id)}
                      className={`mt-2 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-semibold tracking-wide text-fg-muted uppercase transition-colors hover:bg-surface-2 hover:text-fg ${FOCUS_RING}`}
                    >
                      {group.section.label}
                      <ChevronDownIcon
                        className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${folded.has(group.section.id) ? "-rotate-90" : ""}`}
                      />
                    </button>
                  </h3>
                )}
                <ul
                  id={group.section ? `more-section-${group.section.id}` : undefined}
                  hidden={group.section ? folded.has(group.section.id) : false}
                >
                  {group.items.map(({ label, href, icon: Icon }) => (
                    <li key={label}>
                      <Link
                        href={href!}
                        aria-current={isActive(pathname, href!) ? "page" : undefined}
                        className={`${SHEET_ROW} ${FOCUS_RING}`}
                      >
                        <Icon className="h-5 w-5" />
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            {soon.map(({ label, icon: Icon }) => (
              <li key={label}>
                <span className={`${SHEET_ROW} text-fg-muted hover:bg-transparent hover:text-fg-muted`}>
                  <Icon className="h-5 w-5" />
                  {label}
                  <SoonTag />
                </span>
              </li>
            ))}
            <li>
              <Link href="/account" className={`${SHEET_ROW} ${FOCUS_RING}`}>
                <UserIcon className="h-5 w-5" />
                Profile
              </Link>
            </li>
          </ul>

          <div className="mt-2 border-t border-line pt-3">
            <InstallApp className="mb-3 w-full text-center" />
            <Button variant="secondary" className="w-full" loading={pending} onClick={signOut}>
              {!pending && <LogOutIcon className="h-4 w-4" />}
              Sign out
            </Button>
            {error && (
              <p role="alert" className="mt-2 text-center text-xs font-medium text-danger-text">
                {error}
              </p>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
