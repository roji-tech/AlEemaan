import Link from "next/link";
import type { ComponentType, ReactNode, SVGProps } from "react";
import { ROLE_LABELS } from "@/lib/roles";
import type { BranchToday, MarksCount, MyTeaching } from "@/lib/academics/staff-overview";
import { BookOpenIcon, ClipboardIcon, GraduationCapIcon, UsersIcon } from "@/components/ui/icons";
import { ProgressBar } from "@/components/ui/ProgressBar";

// The staff overview's sections (task 0139): figures, my classes, my subjects and what is happening in each branch. Server components: they only draw what they are given.

const TILE = "rounded-2xl border border-line bg-surface p-5 shadow-card";
const LINK_FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const HEADING = "text-sm font-semibold tracking-wider text-fg-muted uppercase";
const CHIP = "rounded-full bg-surface-2 px-3 py-1 text-sm text-fg";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const dayText = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));

/// "3 draft · 5 waiting for approval · 4 approved or published", leaving out what there is none of.
export function marksStages(marks: MarksCount): string {
  return [
    marks.draft > 0 && `${marks.draft} draft`,
    marks.submitted > 0 && `${marks.submitted} waiting for approval`,
    marks.approved + marks.published > 0 && `${marks.approved + marks.published} approved or published`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/// A bar and the words for it; the words carry the meaning, the bar is beside them.
export function MarksBar({ marks }: { marks: MarksCount }) {
  return (
    <div>
      <p className="text-sm text-fg">
        {marks.entered} of {marks.expected} marks entered
      </p>
      <ProgressBar value={marks.entered} max={marks.expected} />
    </div>
  );
}

function Figure({
  label,
  value,
  note,
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}) {
  return (
    <li className={`${TILE} flex items-start gap-4`}>
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand-fg">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-sm text-fg-muted">{label}</p>
        <p className="text-2xl font-bold tracking-tight text-fg">{value}</p>
        {note && <p className="mt-0.5 text-xs text-fg-muted">{note}</p>}
      </div>
    </li>
  );
}

export function Figures({ teaching }: { teaching: MyTeaching }) {
  const marks = teaching.marks;
  return (
    <section aria-label="Your figures">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Classes" value={teaching.classes.length} icon={GraduationCapIcon} />
        <Figure label="Subjects you teach" value={teaching.subjects.length} icon={BookOpenIcon} />
        <Figure label="Pupils" value={teaching.pupils} icon={UsersIcon} />
        <Figure
          label="Marks entered this term"
          value={marks ? `${marks.entered} of ${marks.expected}` : "—"}
          note={marks ? marksStages(marks) : "Nothing to enter yet"}
          icon={ClipboardIcon}
        />
      </ul>
    </section>
  );
}

export function MyClasses({ teaching, showBranch }: { teaching: MyTeaching; showBranch: boolean }) {
  return (
    <section aria-labelledby="my-classes-heading">
      <h2 id="my-classes-heading" className={HEADING}>
        My classes
      </h2>
      {teaching.classes.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
          You are not a class teacher or subject teacher of any class yet. An administrator sets this on Academics: the class teacher on the
          Classes tab, subjects on the Staff tab. Your staff record must also be linked to your sign-in.
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {teaching.classes.map((c) => (
            <li key={c.armId} className={`${TILE} relative flex flex-col gap-3 transition-shadow hover:shadow-md`}>
              <div>
                <h3 className="text-base font-semibold wrap-break-word text-fg">
                  <Link
                    href={`/my-classes/${c.armId}`}
                    prefetch={false}
                    className={`rounded after:absolute after:inset-0 after:content-[''] hover:underline ${LINK_FOCUS}`}
                  >
                    {c.label}
                  </Link>
                </h3>
                <p className="text-sm text-fg-muted">
                  {plural(c.pupils, "pupil")}
                  {showBranch ? ` · ${c.branchName}` : ""}
                </p>
              </div>
              <ul className="flex flex-wrap gap-2" aria-label={`Your part in ${c.label}`}>
                {c.isClassTeacher && (
                  <li className="rounded-full bg-brand-tint px-3 py-1 text-sm font-semibold text-brand-fg">Class teacher</li>
                )}
                {c.subjects.map((s) => (
                  <li key={s.id} className={CHIP}>
                    {s.name}
                  </li>
                ))}
              </ul>
              {c.marks && <MarksBar marks={c.marks} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MySubjects({ teaching, showBranch }: { teaching: MyTeaching; showBranch: boolean }) {
  if (teaching.subjects.length === 0) return null;
  return (
    <section aria-labelledby="my-subjects-heading">
      <h2 id="my-subjects-heading" className={HEADING}>
        My subjects
      </h2>
      <ul className={`mt-4 divide-y divide-line ${TILE} py-2`}>
        {teaching.subjects.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-semibold wrap-break-word text-fg">
              {s.name}
              {showBranch && <span className="font-normal text-fg-muted"> · {s.branchName}</span>}
            </p>
            <ul className="flex flex-wrap gap-2" aria-label={`Classes you teach ${s.name}`}>
              {s.classes.map((c) => (
                <li key={c.armId}>
                  <Link
                    href={`/my-classes/${c.armId}`}
                    prefetch={false}
                    className={`inline-flex min-h-11 items-center rounded-full border border-line-strong px-4 text-sm font-semibold text-fg hover:bg-surface-2 ${LINK_FOCUS}`}
                  >
                    {c.label}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function holiday(b: BranchToday): string {
  const next = b.nextBreak;
  if (!next) return "None set";
  const range = next.start === next.end ? dayText(next.start) : `${dayText(next.start)} to ${dayText(next.end)}`;
  return next.startsIn <= 0
    ? `${next.label}: on now, until ${dayText(next.end)}`
    : `${next.label}: ${range} (in ${plural(next.startsIn, "day")})`;
}

function termText(b: BranchToday): string {
  if (!b.term) return "No current term set";
  const { label, day, of, left } = b.term;
  return day === null ? label : `${label}: day ${day} of ${of}, ${plural(left ?? 0, "day")} left`;
}

export function Branches({ branches }: { branches: BranchToday[] }) {
  return (
    <section aria-labelledby="branches-heading">
      <h2 id="branches-heading" className={HEADING}>
        {branches.length === 1 ? "Your branch" : "Your branches"}
      </h2>
      <ul className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {branches.map((b) => (
          <li key={b.branchId} className={TILE}>
            <p className="font-semibold wrap-break-word text-fg">{b.branchName}</p>
            <p className="text-sm text-fg-muted">{ROLE_LABELS[b.role]}</p>
            <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-fg-muted">Session</dt>
              <dd className="text-fg">{b.session ?? "No active session"}</dd>
              <dt className="text-fg-muted">Term</dt>
              <dd className="text-fg">{termText(b)}</dd>
              <dt className="text-fg-muted">Next holiday</dt>
              <dd className="text-fg">{holiday(b)}</dd>
              {b.departments.length > 0 && (
                <>
                  <dt className="text-fg-muted">{b.departments.length === 1 ? "Department" : "Departments"}</dt>
                  <dd className="text-fg">{b.departments.map((d) => `${d.name}${d.isHead ? " (head)" : ""}`).join(", ")}</dd>
                </>
              )}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}
