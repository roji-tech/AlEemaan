"use client";

import { useState, useSyncExternalStore } from "react";
import { CalendarIcon, XIcon } from "@/components/ui/icons";
import { todayNumber } from "@/lib/academics/session-progress";
import { endingLines, type EndingTerm } from "@/lib/academics/term-ending-rules";

// The bar under the top bar when a term ends within ten days (task 0155). It stays while the page scrolls; the × hides it for the rest of that day, on this browser.

const KEY = "term-ending-hidden-on";
const never = () => () => {};
const stored = () => {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export function TermEndingNotice({ terms, nameBranches }: { terms: EndingTerm[]; nameBranches: boolean }) {
  // The viewer's own day: known only in the browser, so the server draws nothing.
  const today = useSyncExternalStore(
    never,
    () => todayNumber(new Date()),
    () => null,
  );
  const hiddenOn = useSyncExternalStore(never, stored, () => null);
  const [closed, setClosed] = useState(false);
  if (today === null || closed || hiddenOn === String(today)) return null;
  const lines = endingLines(terms, today, nameBranches);
  if (lines.length === 0) return null;
  return (
    <div role="region" aria-label="Term ending soon" className="sticky top-15 z-10 bg-canvas print:hidden">
      <div className="flex items-center gap-3 border-b border-warn-line bg-warn-bg py-1 pr-2 pl-4 text-sm font-medium text-warn-fg sm:pr-4 sm:pl-6">
        <CalendarIcon aria-hidden="true" className="h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1 py-1 wrap-break-word">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <button
          type="button"
          aria-label="Hide until tomorrow"
          onClick={() => {
            try {
              window.localStorage.setItem(KEY, String(today));
            } catch {
              // a private window: it comes back on the next page load
            }
            setClosed(true);
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <XIcon aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
