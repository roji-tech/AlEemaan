import type { ReactNode } from "react";
import { Lead, Second } from "@/components/names/Names";

// What a person's file page is made of (a pupil's, task 0141; a member of staff's, task 0143), so the two look and behave alike.

export const TILE = "rounded-2xl border border-line bg-surface p-5 shadow-card";
export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
export const SECONDARY = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-2 ${FOCUS}`;
export const CHIP = "shrink-0 rounded-full border border-line-strong bg-surface-2 px-3 py-1 text-xs font-semibold text-fg-2";
export const EMPTY = "rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted";
export const LINK = `inline-flex min-h-11 items-center rounded text-sm font-semibold break-all text-brand-fg hover:underline ${FOCUS}`;

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/// "2015-03-09" as "9 Mar 2015".
export const formatDay = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
/// Whole years between two "YYYY-MM-DD" days.
export const ageOn = (born: string, today: string) =>
  Number(today.slice(0, 4)) - Number(born.slice(0, 4)) - (today.slice(5) < born.slice(5) ? 1 : 0);

/// The head of the page: the picture, the name (the page's one level-1 heading), a line about the person, their Arabic name, status chips and what can be done.
export function ProfileHeader({
  photo,
  name,
  description,
  arabicText,
  branchId,
  chips,
  actions,
}: {
  photo: ReactNode;
  name: string;
  description: ReactNode;
  arabicText?: string | null;
  branchId?: string | null;
  chips?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={`flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:gap-6 sm:text-left ${TILE}`}>
      <div className="shrink-0">{photo}</div>
      <div className="w-full min-w-0 space-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight wrap-break-word text-fg sm:text-3xl">
            <Lead english={name} arabic={arabicText} branchId={branchId} />
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted sm:text-base">{description}</p>
          {arabicText && (
            <p className="mt-1 text-lg text-fg">
              <Second english={name} arabic={arabicText} branchId={branchId} />
            </p>
          )}
        </div>
        {chips && <div className="flex flex-wrap justify-center gap-2 sm:justify-start">{chips}</div>}
        {actions && (
          <nav aria-label={`Work for ${name}`} className="flex flex-wrap justify-center gap-2 sm:justify-start">
            {actions}
          </nav>
        )}
      </div>
    </header>
  );
}

/// Labelled facts in a card: one column on a phone, two or three where there is room.
export function Facts({ facts }: { facts: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className={`grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3 ${TILE}`}>
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm text-fg-muted">{label}</dt>
          <dd className="font-semibold wrap-break-word text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
