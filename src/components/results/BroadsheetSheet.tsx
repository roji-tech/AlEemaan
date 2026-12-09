import { Noto_Naskh_Arabic } from "next/font/google";
import { ArabicText } from "@/components/ui/ArabicText";
import {
  formatBroadsheetPercent,
  formatBroadsheetScore,
  paginateBroadsheetRows,
  type BroadsheetData,
  type BroadsheetRow,
} from "@/lib/academics/broadsheet-rules";

const naskh = Noto_Naskh_Arabic({ subsets: ["arabic"], variable: "--font-arabic", display: "swap" });
const AR = "font-(family-name:--font-arabic)";
const CELL = "border border-[#cbd5e1] px-2 py-1.5 align-middle";
const PDF_CELL = "border border-[#cbd5e1] px-1.5 py-1 align-middle";

function BroadsheetHeader({ data }: { data: BroadsheetData }) {
  const arabicParts = [data.class.arabicText, data.class.armArabicText].filter(Boolean).join(" ");
  const classTitle = [data.class.label, data.class.gradeLabel ? `(${data.class.gradeLabel})` : null].filter(Boolean).join(" ");
  const sessionTitle = [data.session.arabicText, data.session.label].filter(Boolean).join(" · ");

  return (
    <header className="mb-3 text-center">
      {arabicParts && (
        <p lang="ar" dir="rtl" className={`${AR} text-lg font-bold text-[#0c3c78]`}>
          {arabicParts}
        </p>
      )}
      <h2 className="text-lg font-extrabold tracking-wide text-[#0c3c78] uppercase sm:text-xl">{data.school.name}</h2>
      <p className="mt-0.5 text-xs font-semibold text-slate-700">
        {data.branch.name} · {classTitle} — {sessionTitle} — Broadsheet
      </p>
    </header>
  );
}

function BroadsheetBanner({ data }: { data: BroadsheetData }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0c3c78] px-3 py-1.5 text-xs font-semibold text-white [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
      <span>{data.bannerLabel}</span>
      <span>
        {data.rows.length} {data.rows.length === 1 ? "pupil" : "pupils"} · {data.subjects.length}{" "}
        {data.subjects.length === 1 ? "subject" : "subjects"}
        {data.preview ? " · Preview (includes unpublished)" : ""}
      </span>
    </div>
  );
}

function BroadsheetTable({ data, rows, compact = false }: { data: BroadsheetData; rows: readonly BroadsheetRow[]; compact?: boolean }) {
  const cell = compact ? PDF_CELL : CELL;
  const colCount = 6 + data.subjects.length;

  return (
    <table className={`w-full border-collapse ${compact ? "text-[11px]" : "text-xs sm:text-[13px]"} text-slate-900`}>
      <caption className="sr-only">
        Combined broadsheet for {data.class.label}, {data.bannerLabel}, {data.session.label}
      </caption>
      <thead>
        <tr className="bg-[#f8fafc] font-bold text-slate-900 [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
          <th scope="col" className={`${cell} w-10 text-center`}>
            Pos
          </th>
          <th scope="col" className={`${cell} w-20 text-center whitespace-nowrap`}>
            Roll
          </th>
          <th scope="col" className={`${cell} ${compact ? "min-w-40" : "min-w-44"} text-left`}>
            Name
          </th>
          {data.subjects.map((sub) => (
            <th key={sub.id} scope="col" className={`${cell} text-center font-semibold`}>
              {sub.arabicText ? (
                <>
                  <span lang="ar" dir="rtl" className={`block ${AR} text-[13px] font-bold`}>
                    {sub.arabicText}
                  </span>
                  <span className="mt-0.5 block text-[9px] font-medium text-slate-600">{sub.name}</span>
                </>
              ) : (
                <span>{sub.name}</span>
              )}
            </th>
          ))}
          <th scope="col" className={`${cell} w-14 text-center`}>
            Total
          </th>
          <th scope="col" className={`${cell} w-16 text-center`}>
            %
          </th>
          <th scope="col" className={`${cell} w-14 text-center`}>
            Grade
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={colCount} className={`${cell} py-6 text-center text-slate-600`}>
              No pupils are enrolled in this class for this session yet.
            </td>
          </tr>
        ) : (
          rows.map((row) => (
            <tr key={row.studentId} className="bg-white even:bg-[#fafcff] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
              <td className={`${cell} text-center font-semibold text-slate-700 tabular-nums`}>{row.position ?? "—"}</td>
              <td className={`${cell} text-center text-slate-700 tabular-nums`}>{row.roll}</td>
              <th scope="row" className={`${cell} text-left font-medium text-slate-900`}>
                <span>{row.name}</span>
                {row.arabicText && <ArabicText value={row.arabicText} className={`${AR} ml-2 text-xs text-slate-600`} />}
              </th>
              {data.subjects.map((sub) => (
                <td key={sub.id} className={`${cell} text-center tabular-nums`}>
                  {formatBroadsheetScore(row.scores[sub.id] ?? null)}
                </td>
              ))}
              <td className={`${cell} text-center font-bold text-slate-900 tabular-nums`}>{formatBroadsheetScore(row.total)}</td>
              <td className={`${cell} text-center font-bold text-[#0c4a9c] tabular-nums`}>{formatBroadsheetPercent(row.average)}</td>
              <td className={`${cell} text-center font-bold text-slate-900`}>{row.grade ?? ""}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

export function BroadsheetSheet({ data }: { data: BroadsheetData }) {
  return (
    <article
      aria-label={`Broadsheet for ${data.class.label}`}
      data-broadsheet-sheet
      className={`${naskh.variable} rounded-2xl border border-[#cbd5e1] bg-white p-4 text-slate-900 shadow-card sm:p-6 print:break-after-page print:rounded-none print:border-0 print:p-0 print:shadow-none print:last:break-after-auto`}
    >
      <BroadsheetHeader data={data} />
      <BroadsheetBanner data={data} />
      <div
        role="region"
        aria-label="Broadsheet scores"
        tabIndex={0}
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0c3c78] print:overflow-visible"
      >
        <BroadsheetTable data={data} rows={data.rows} />
      </div>
    </article>
  );
}

const PDF_FIRST_PAGE_ROWS = 16;
const PDF_NEXT_PAGE_ROWS = 20;

/// How many pages a class takes in the PDF (the panel numbers the pages of several classes one after another with it).
export const broadsheetPdfPageCount = (rows: readonly BroadsheetRow[]) =>
  paginateBroadsheetRows(rows, PDF_FIRST_PAGE_ROWS, PDF_NEXT_PAGE_ROWS).length;

export function BroadsheetPdfPages({
  data,
  setPageRef,
}: {
  data: BroadsheetData;
  setPageRef: (index: number, el: HTMLDivElement | null) => void;
}) {
  const pages = paginateBroadsheetRows(data.rows, PDF_FIRST_PAGE_ROWS, PDF_NEXT_PAGE_ROWS);
  // Each page is at least 1060 px wide and as wide as its table needs when the class has many subjects: a fixed width cut the right-hand columns off the PDF (task 0173).
  return (
    <div data-theme="light" aria-hidden="true" className={`${naskh.variable} pointer-events-none fixed top-0 -left-[99999px] z-[-1]`}>
      {pages.map((chunk, index) => (
        <div key={index} ref={(el) => setPageRef(index, el)} className="w-max min-w-[1060px] bg-white p-5 text-[#0f172a]">
          {index === 0 ? (
            <>
              <BroadsheetHeader data={data} />
              <BroadsheetBanner data={data} />
            </>
          ) : (
            <div className="mb-2 flex items-center justify-between border-b border-[#cbd5e1] pb-1 text-xs font-semibold text-[#0c3c78]">
              <span>
                {data.school.name} — {data.class.label} — {data.session.label} — {data.bannerLabel}
              </span>
              <span>
                Page {index + 1} of {pages.length}
              </span>
            </div>
          )}
          <BroadsheetTable data={data} rows={chunk} compact />
        </div>
      ))}
    </div>
  );
}
