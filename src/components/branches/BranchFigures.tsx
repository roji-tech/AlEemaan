import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { BookOpenIcon, BuildingIcon, GraduationCapIcon, ShieldCheckIcon, UsersIcon } from "@/components/ui/icons";
import { percent, type AttendanceDay, type Count } from "@/lib/branches/figures-rules";
import type { BranchFiguresData } from "@/lib/branches/figures";
import { formatNaira } from "@/lib/finance/format";

// The figures of a branch's page (task 0201): cards, bars, columns and a meter in plain HTML. Each chart is one series in the brand colour, and every value is also written as text.

const naira = (kobo: number) => formatNaira(kobo / 100);
const day = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function BranchFigures({ figures }: { figures: BranchFiguresData }) {
  const cards: { label: string; value: number; icon: ReactNode }[] = [
    { label: "Pupils", value: figures.pupils, icon: <GraduationCapIcon className="h-5 w-5" /> },
    { label: "Staff", value: figures.staff, icon: <UsersIcon className="h-5 w-5" /> },
    { label: "Classes", value: figures.classes, icon: <BuildingIcon className="h-5 w-5" /> },
    { label: "Subjects", value: figures.subjects, icon: <BookOpenIcon className="h-5 w-5" /> },
    { label: "Guardians", value: figures.guardians, icon: <UsersIcon className="h-5 w-5" /> },
    { label: "People with an account", value: figures.accounts, icon: <ShieldCheckIcon className="h-5 w-5" /> },
  ];
  const { fees } = figures;

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => (
          <div key={card.label} className="min-w-0 rounded-2xl border border-line bg-surface p-4 shadow-card">
            <span aria-hidden="true" className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-brand-tint text-brand-fg">
              {card.icon}
            </span>
            <dt className="text-xs font-medium text-fg-muted">{card.label}</dt>
            <dd className="mt-0.5 text-2xl font-bold text-fg tabular-nums">{card.value.toLocaleString("en-GB")}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Pupils by class" note="Current session">
          {figures.pupilsByClass === null ? (
            <Empty>There is no current session yet.</Empty>
          ) : figures.pupilsByClass.length === 0 ? (
            <Empty>No pupils are placed in a class yet.</Empty>
          ) : (
            <Bars label="Pupils by class" rows={figures.pupilsByClass} />
          )}
        </Panel>

        <Panel title="Pupils and staff">
          {figures.pupils === 0 && figures.staff === 0 ? (
            <Empty>No pupils or staff are registered yet.</Empty>
          ) : (
            <div className="space-y-5">
              <Bars label="Pupils by gender" rows={figures.pupilsByGender} />
              <Bars label="Staff by kind" rows={figures.staffByKind} />
            </div>
          )}
        </Panel>

        <Panel title="Attendance" note="Present or late, on the last days with a roll">
          {figures.attendance.length === 0 ? <Empty>No roll has been taken recently.</Empty> : <Columns days={figures.attendance} />}
        </Panel>

        <Panel title="Fees" note="All terms">
          {fees.invoices === 0 ? (
            <Empty>No invoices have been issued yet.</Empty>
          ) : (
            <div className="space-y-4">
              <p className="text-3xl font-bold text-fg tabular-nums">
                {fees.ratePercent}% <span className="text-sm font-medium text-fg-muted">collected</span>
              </p>
              <Track share={fees.ratePercent} />
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <Money label="Invoiced" value={naira(fees.invoiced)} />
                <Money label="Collected" value={naira(fees.collected)} />
                <Money label="Outstanding" value={naira(fees.outstanding)} />
                <Money label="Overdue" value={naira(fees.overdue)} />
              </dl>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="text-lg font-semibold text-fg">{title}</h2>
      {note && <p className="text-xs text-fg-muted">{note}</p>}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-fg-muted">{children}</p>;

function Money({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="font-semibold break-words text-fg tabular-nums">{value}</dd>
    </div>
  );
}

/// A filled share of a track, drawn as SVG (the page's policy allows no inline styles). The number it stands for is written beside it, so it is hidden from a screen reader.
function Track({ share }: { share: number }) {
  return (
    <svg aria-hidden="true" focusable="false" className="block h-2 w-full">
      <rect x="0" y="0" width="100%" height="100%" rx="4" className="fill-surface-2" />
      {share > 0 && <rect x="0" y="0" width={`${share}%`} height="100%" rx="4" className="fill-brand" />}
    </svg>
  );
}

/// Horizontal bars, each measured against the largest.
function Bars({ label, rows }: { label: string; rows: Count[] }) {
  const most = Math.max(...rows.map((row) => row.value), 0);
  return (
    <ul aria-label={label} className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.label}>
          <div className="mb-1 flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-fg-2">{row.label}</span>
            <span className="font-semibold text-fg tabular-nums">{row.value.toLocaleString("en-GB")}</span>
          </div>
          <Track share={percent(row.value, most)} />
        </li>
      ))}
    </ul>
  );
}

/// One column a day, on a 0 to 100% scale.
function Columns({ days }: { days: AttendanceDay[] }) {
  const latest = days[days.length - 1];
  return (
    <div>
      <p className="text-3xl font-bold text-fg tabular-nums">
        {percent(latest.present, latest.marked)}% <span className="text-sm font-medium text-fg-muted">on {day(latest.date)}</span>
      </p>
      <ul aria-label="Attendance by day" className="mt-3 flex h-32 items-stretch gap-0.5 border-b border-line">
        {days.map((d) => {
          const share = percent(d.present, d.marked);
          const words = `${day(d.date)}: ${share}% (${d.present} of ${d.marked})`;
          return (
            <li key={d.date} title={words} className="max-w-8 min-w-0 flex-1">
              <span className="sr-only">{words}</span>
              <svg aria-hidden="true" focusable="false" viewBox="0 0 10 100" preserveAspectRatio="none" className="h-full w-full">
                <rect x="0" y={100 - share} width="10" height={share} className="fill-brand" />
              </svg>
            </li>
          );
        })}
      </ul>
      <div aria-hidden="true" className="mt-1 flex justify-between text-xs text-fg-muted">
        <span>{day(days[0].date)}</span>
        {days.length > 1 && <span>{day(latest.date)}</span>}
      </div>
    </div>
  );
}
