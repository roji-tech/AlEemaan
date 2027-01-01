import { Noto_Naskh_Arabic } from "next/font/google";
import type { ReactNode } from "react";
import { SiteImage } from "@/components/site/SiteImage";
import type { Card } from "@/components/results/ReportCard";
import { SignatureImage } from "@/components/signatures/SignatureImage";
import { classText } from "@/lib/academics/report-card-rules";
import {
  LEVEL_LINE,
  ROW_ATTENDANCE,
  ROW_GRAND_TOTAL,
  ROW_PERCENTAGE,
  bandFor,
  classArabic,
  sheetNames,
  type ArabicLayout,
} from "@/lib/results/arabic-sheet";
import { SCHOOL } from "@/schools";

// The school's printed Arabic report sheet (task 0137), one drawing for the primary, junior secondary and senior secondary sheets: the layout code only changes the level line and the Arabic
// names beside the subjects. Laid out as the paper is: letterhead in both languages, the pupil's lines, one table read RIGHT TO LEFT (number, subject, marks, grade, remark), attendance, grand
// total and percentage under the subjects, then the overall grade and the three signatures. Drawn as paper (white, black) in both themes; sized to print on one A4 page.

const naskh = Noto_Naskh_Arabic({ subsets: ["arabic"], variable: "--font-arabic", display: "swap" });

/// The school's name at the top of the sheet, in both languages (`src/schools/<school>.ts`).
const HEADING = SCHOOL.reportCard.arabicSheet;

const AR = "font-(family-name:--font-arabic)";
const CELL = "border border-black px-1 py-1 align-middle break-words sm:px-1.5 print:px-1.5 print:py-[4px]";
/// The two names of a subject side by side as on the paper; stacked on a phone, so the table never needs to scroll sideways.
const PAIR = "flex flex-col gap-x-2 sm:flex-row sm:items-center sm:justify-between print:flex-row print:items-center print:justify-between";

const fmt = (n: number) => String(Math.round(n * 100) / 100);
/// "Not registered", the school's wording for a subject a pupil does not offer (the maintainer, 2026-12-03).
const NOT_OFFERED_AR = "غير مسجل";

function Ar({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span lang="ar" dir="rtl" className={`${AR} ${className}`}>
      {children}
    </span>
  );
}

/// "STUDENT'S NAME: ______ اسم الطالب": the English label on the left, what is filled in on the line, the Arabic label on the right.
/// The Arabic name the school wrote, after the English one on its line (task 0138). Nothing when there is none.
function Stored({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  return <Ar className="ml-4 inline-block text-[1.15em] [unicode-bidi:isolate]">{value}</Ar>;
}

function Line({ en, ar, children }: { en: string; ar: string; children: ReactNode }) {
  return (
    <p className="flex items-end gap-2">
      <span className="shrink-0 font-bold uppercase">{en}:</span>
      <span className="min-w-0 flex-1 border-b border-black px-2 text-center font-semibold break-words">{children}</span>
      <Ar className="shrink-0 font-semibold">{ar}</Ar>
    </p>
  );
}

function Signature({ en, ar, children }: { en: string; ar: string; children?: ReactNode }) {
  return (
    <p className="flex items-end gap-1.5 pt-5 print:pt-6">
      <span className="shrink-0 text-[11px] font-bold uppercase">{en}</span>
      <span className="flex min-w-8 flex-1 items-end justify-center gap-2 border-b border-black">{children}</span>
      <Ar className="shrink-0">{ar}</Ar>
    </p>
  );
}

function Row({
  number,
  en,
  ar,
  marks,
  grade,
  remark,
  notOffered = false,
}: {
  number: number;
  en: string;
  ar: string;
  marks?: string;
  grade?: string;
  remark?: string;
  /// The subject was not offered: the three result columns say so as one.
  notOffered?: boolean;
}) {
  return (
    <tr>
      <td className={`${CELL} w-7 text-center sm:w-9 print:w-9`}>
        <span dir="ltr">{number}.</span>
      </td>
      <th scope="row" className={`${CELL} font-semibold`}>
        <span dir="ltr" className={PAIR}>
          <span className="text-left uppercase">{en}</span>
          <Ar className="text-right text-[1.15em]">{ar}</Ar>
        </span>
      </th>
      {notOffered ? (
        <td colSpan={3} className={`${CELL} text-center`}>
          <Ar className="inline-block font-semibold">{NOT_OFFERED_AR}</Ar>{" "}
          <span dir="ltr" className="inline-block text-[9px] uppercase sm:text-[10px] print:text-[10px]">
            Not offered
          </span>
        </td>
      ) : (
        <>
          <td className={`${CELL} w-[15%] text-center font-semibold tabular-nums sm:w-[13%] print:w-[13%]`}>
            <span dir="ltr">{marks}</span>
          </td>
          <td className={`${CELL} w-[13%] text-center font-bold sm:w-[14%] print:w-[14%]`}>{grade}</td>
          <td className={`${CELL} w-[18%] text-center`}>{remark}</td>
        </>
      )}
    </tr>
  );
}

function Head({ ar, en }: { ar: string; en: string }) {
  return (
    <th scope="col" className={`${CELL} text-center`}>
      <Ar className="block font-bold">{ar}</Ar>
      <span dir="ltr" className="block text-[9px] font-bold uppercase sm:text-[10px] print:text-[10px]">
        {en}
      </span>
    </th>
  );
}

export function ArabicReportSheet({ card, origin }: { card: Card; origin: string }) {
  const layout = card.layout?.code as ArabicLayout;
  const level = LEVEL_LINE[layout];
  const options = card.layout?.options;
  const s = card.summary;
  const present = card.attendance?.timesPresent.value ?? null;
  const open = card.attendance?.timesOpen.value ?? null;
  const attendance = present === null ? "—" : open === null ? String(present) : `${present} / ${open}`;
  const overall = bandFor(s.average, card.legend);
  const n = card.subjects.length;
  // Optional subjects not offered (task 0148) are listed after the marked ones and take the next numbers; the totals leave them out.
  const skipped = card.notOffered ?? [];
  const listed = n + skipped.length;
  const verified = options?.verifyLinks === true ? card.subjects.filter((x) => x.verificationToken) : [];

  return (
    <article
      aria-label={`Report card for ${card.student.name}`}
      data-report-template={layout}
      className={`${naskh.variable} mx-auto max-w-[210mm] bg-white p-2 text-[11px] leading-snug text-black sm:p-5 sm:text-[13px] print:max-w-none print:p-0 print:text-[12px] print:[print-color-adjust:exact]`}
    >
      <header className="grid grid-cols-1 items-start gap-2 text-center sm:grid-cols-[1fr_auto_1fr] sm:text-left print:grid-cols-[1fr_auto_1fr] print:text-left">
        <div>
          <h2 className="text-2xl font-extrabold tracking-wide uppercase">{HEADING.en.name}</h2>
          {HEADING.en.rest && <p className="text-[12px] font-bold uppercase">{HEADING.en.rest}</p>}
          {card.school.address && <p className="text-[10px]">{card.school.address}</p>}
          {card.school.phone && <p className="text-[10px]">Tel: {card.school.phone}</p>}
          <div className="mt-2 text-center">
            <p className="text-[11px] font-bold uppercase">Examination office</p>
            <p className="text-lg font-extrabold uppercase">Report sheet</p>
            <p className="text-[13px] font-bold uppercase">{level.en}</p>
          </div>
        </div>
        <div className="order-first flex flex-col items-center sm:order-none print:order-none">
          <Ar className="text-[11px]">بسم الله الرحمن الرحيم</Ar>
          {options?.logo !== false && SCHOOL.logo && (
            <SiteImage
              src={SCHOOL.logo.src}
              alt=""
              width={120}
              height={Math.floor((120 * SCHOOL.logo.height) / SCHOOL.logo.width)}
              className="mt-1 h-20 w-auto"
              loading="eager"
            />
          )}
        </div>
        <div lang="ar" dir="rtl" className={`${AR} text-center`}>
          <p className="text-2xl font-bold">{HEADING.ar.name}</p>
          {HEADING.ar.rest && <p className="text-[15px] font-bold">{HEADING.ar.rest}</p>}
          <p className="mt-2 text-[13px] font-semibold">إدارة الامتحانات</p>
          <p className="text-xl font-bold">كشف الدرجات</p>
          <p className="text-[15px] font-semibold">{level.ar}</p>
        </div>
      </header>

      {card.preview && !card.allPublished && (
        <p
          role="note"
          className={`mt-2 border border-black p-1.5 text-center text-xs font-semibold ${card.signatures?.stamp ? "" : "print:hidden"}`}
        >
          Preview: some of these results are not published yet, so this is not the card parents will see.
        </p>
      )}

      <p className="mt-2 flex items-end justify-center gap-2 text-[11px]">
        <span className="font-bold uppercase">Student no</span>
        <span className="min-w-24 border-b border-black px-2 text-center font-semibold">{card.student.admissionNo}</span>
        <Ar>رقم الطالب/الطالبة</Ar>
      </p>
      <div className="mt-1 space-y-1.5">
        <Line en="Student's name" ar="اسم الطالب/الطالبة">
          {card.student.name}
          <Stored value={card.student.arabicText} />
        </Line>
        <Line en="Session" ar="العام الدراسي">
          {card.period.session} · {card.period.label}
          <Stored value={card.period.sessionArabicText} />
        </Line>
        <Line en="Class" ar="الصف">
          {card.class ? classText(card.class, options?.classArm === true) : "—"}
          <Stored value={card.class ? classArabic(card.class, options?.classArm === true) : ""} />
        </Line>
      </div>

      <div className="mt-3">
        <table dir="rtl" className="w-full border-collapse">
          <caption className="sr-only">Subjects, marks and grades</caption>
          <thead>
            <tr>
              <th scope="col" className={`${CELL} w-7 sm:w-9 print:w-9`}>
                <span className="sr-only">Number</span>
              </th>
              <th scope="col" className={CELL}>
                <span dir="ltr" className={`${PAIR} text-[1.1em] font-bold`}>
                  <span className="uppercase">Subject</span>
                  <Ar>المواد الدراسية</Ar>
                </span>
              </th>
              <Head ar="الدرجات" en="Marks" />
              <Head ar="الدرجة المكتسبة" en="Grade" />
              <Head ar="الملاحظة" en="Remark" />
            </tr>
          </thead>
          <tbody>
            {listed === 0 && (
              <tr>
                <td colSpan={5} className={`${CELL} text-center`}>
                  <span dir="ltr">No published results for this term yet.</span>
                </td>
              </tr>
            )}
            {card.subjects.map((x, i) => {
              const names = sheetNames(layout, x.name, x.arabicText);
              return (
                <Row
                  key={x.subjectId}
                  number={i + 1}
                  en={names.english}
                  ar={names.arabic}
                  marks={card.blank ? "" : fmt(x.total)}
                  grade={x.gradeLetter}
                  remark={x.gradeRemark}
                />
              );
            })}
            {skipped.map((x, i) => {
              const names = sheetNames(layout, x.name, x.arabicText);
              return <Row key={x.subjectId} number={n + i + 1} en={names.english} ar={names.arabic} notOffered />;
            })}
            <Row number={listed + 1} en={ROW_ATTENDANCE.en} ar={ROW_ATTENDANCE.ar} marks={attendance} />
            <Row
              number={listed + 2}
              en={ROW_GRAND_TOTAL.en}
              ar={ROW_GRAND_TOTAL.ar}
              marks={n === 0 || card.blank ? "—" : `${fmt(s.totalScore)} / ${fmt(s.totalMax)}`}
            />
            <Row
              number={listed + 3}
              en={ROW_PERCENTAGE.en}
              ar={ROW_PERCENTAGE.ar}
              marks={s.average === null ? "—" : `${fmt(s.average)}%`}
            />
          </tbody>
        </table>
      </div>

      <p className="mt-3 flex items-end gap-2 print:break-inside-avoid">
        <span className="shrink-0 text-[11px] font-bold uppercase">Overall grade</span>
        <span className="min-w-8 flex-1 border-b border-black text-center font-bold">
          {overall ? `${overall.letter} · ${overall.remark}` : ""}
        </span>
        <Ar className="shrink-0 font-semibold">التقدير العام</Ar>
      </p>
      {options?.signatureLine !== false && (
        <section aria-label="Signatures" className="print:break-inside-avoid">
          <div className="grid gap-x-6 sm:grid-cols-2 print:grid-cols-2">
            <Signature en="Principal's sign." ar="توقيع الوكيل">
              {card.signatures?.principal && <SignatureImage kind="PRINCIPAL" signature={card.signatures.principal} />}
              {card.signatures?.stamp && <SignatureImage kind="STAMP" signature={card.signatures.stamp} />}
            </Signature>
            <Signature en="Exam director's sign." ar="توقيع مدير الامتحانات" />
          </div>
          <div className="mx-auto sm:w-2/3 print:w-2/3">
            <Signature en="Proprietor's sign." ar="توقيع المدير" />
          </div>
        </section>
      )}

      {verified.length > 0 && (
        <section aria-label="Verification" className="mt-3 border-t border-black pt-1 text-[9px] print:break-inside-avoid print:text-[6px]">
          <h3 className="font-semibold">Verify these results</h3>
          <ul className="break-all sm:columns-2 print:columns-2">
            {verified.map((x) => (
              <li key={x.subjectId}>
                {x.name}: {origin}/verify/{x.verificationToken}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
