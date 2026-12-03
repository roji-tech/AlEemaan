"use client";

import { usePathname } from "next/navigation";
import { PAGE_LABELS } from "./nav";

// The addresses with an id in them: a class's own page (task 0139), a pupil's file (task 0141) and a staff member's (task 0143).
const WITH_ID = [
  ["/my-classes/", "My class"],
  ["/students/", "Student"],
  ["/staff/", "Staff member"],
] as const;

/// "Admin / Branches" — where you are, in the top bar. Two levels only: the person's section
/// and the page. `aria-current="page"` marks the last crumb.
export function Breadcrumb({ section }: { section: string }) {
  const pathname = usePathname();
  const page = PAGE_LABELS[pathname] ?? WITH_ID.find(([start]) => pathname.startsWith(start))?.[1];

  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex items-center gap-2 text-sm">
        <li className="text-fg-muted">{section}</li>
        {page && (
          <>
            <li aria-hidden="true" className="text-fg-muted">
              /
            </li>
            <li aria-current="page" className="font-semibold text-fg">
              {page}
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}
