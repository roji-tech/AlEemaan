import type { ReactNode } from "react";
import { SiteImage } from "@/components/site/SiteImage";
import { TRAIT_SCALE } from "@/lib/results/report-traits-rules";
import { legendLine } from "@/lib/results/grade-legend";
import type { Card } from "@/components/results/ReportCard";
import { SignatureImage } from "@/components/signatures/SignatureImage";
import { classText } from "@/lib/academics/report-card-rules";

// The school's four printed report cards (task 0116): pre-school, basic, junior secondary and senior secondary. One component draws all four from the card's data, so the subjects, the trait
// groups, the grade legend and the dates come from the class's template and the pupil's results, never from a list written here. It is drawn as PAPER (white, dark text) in both themes so
// the colours are the printed ones: a green header band taken from the logo, light tinted table heads and trait bands. Print-safe: colours are kept when printing (print-color-adjust), the
// text on the band is white on a dark green and every figure is black on white or a light tint, so a black-and-white print stays legible; compact type so a card fits one A4 page where it can.

export const TEMPLATE_LAYOUTS = ["PRESCHOOL", "BASIC", "JUNIOR", "SENIOR"] as const;
export type TemplateLayout = (typeof TEMPLATE_LAYOUTS)[number];
export const isTemplateLayout = (code: string | undefined): code is TemplateLayout =>
  !!code && (TEMPLATE_LAYOUTS as readonly string[]).includes(code);

const EXACT = "[print-color-adjust:exact] [-webkit-print-color-adjust:exact]";
const BAND = `bg-neutral-700 text-white ${EXACT}`;
const HEAD = `bg-neutral-200 text-black ${EXACT}`;
const TINT = `bg-neutral-100 text-black ${EXACT}`;
const CELL = "border border-black px-1 py-0.5 align-middle break-words print:px-0.5 print:py-0";

const LEVEL: Record<TemplateLayout, string> = {
  PRESCHOOL: "(Pre-school)",
  BASIC: "Basic class (Grade 1-6)",
  JUNIOR: "Junior secondary school (Year 7-9)",
  SENIOR: "Senior secondary school (Year 10 - 12)",
};
const fmt = (n: number) => String(Math.round(n * 100) / 100);
const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};
const longDate = (iso: string | null | undefined) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }) : "—";
const dash = (n: number | null | undefined) => (n === null || n === undefined ? "—" : String(n));

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-1.5 border-b border-black py-0.5">
      <dt className="shrink-0 text-[10px] font-bold tracking-wide uppercase">{label}</dt>
      <dd className="min-w-0 font-semibold break-words">{children}</dd>
    </div>
  );
}

function SignLine({ label, note, children }: { label: string; note: string; children?: ReactNode }) {
  return (
    <div className="mt-2 print:mt-1">
      {/* The line to sign on, or the signature images standing on it (task 0146). */}
      <div
        className={`flex items-end justify-center gap-3 border-b border-dashed border-black ${children ? "min-h-6 print:min-h-4" : "h-6 print:h-4"}`}
      >
        {children}
      </div>
      <p className="mt-0.5 flex justify-between text-[10px]">
        <span>{label}</span>
        <span>{note}</span>
      </p>
    </div>
  );
}

export function TemplateReportCard({ card, origin }: { card: Card; origin: string }) {
  const code = card.layout?.code as TemplateLayout;
  const primary = code === "PRESCHOOL" || code === "BASIC";
  const secondary = !primary;
  const m = /^\s*al[-\s]?e+man\b[\s.,-]*/i.exec(card.school.name);
  const brand = (m ? m[0].trim() : "Al-Eeman").toUpperCase();
  const rest = m ? card.school.name.slice(m[0].length) : card.school.name;
  const s = card.summary;
  const mark = (n: number) => (card.blank ? "" : fmt(n));
  const terms = card.subjects[0]?.termScores ?? [];
  const earlier = terms.slice(1); // the current term is the first
  const sumOf = (pick: (x: Card["subjects"][number]) => number) => card.subjects.reduce((n, x) => n + pick(x), 0);
  const att = card.attendance;
  const scaleLine = TRAIT_SCALE.map((t) => `${t.rating} ${t.label}`).join(" · ");
  const hasAnnual = card.subjects.some((x) => x.annual !== null && x.annual !== undefined);
  /// How many columns follow the total: the earlier terms, the annual figures, position, grade, remark and signature.
  const afterTotal = Math.max(1, earlier.length + (hasAnnual && earlier.length > 0 ? 2 : 0) + 1 + (secondary ? 1 : 0) + 2);

  return (
    <article
      aria-label={`Report card for ${card.student.name}`}
      data-report-template={code}
      className="mx-auto flex aspect-[186/273] max-w-[210mm] flex-col rounded-xl border border-black bg-white p-4 text-[11px] leading-snug text-black print:h-[273mm] print:max-w-none print:aspect-auto print:overflow-hidden print:rounded-none print:border-0 print:p-0 print:text-[9px] print:leading-tight"
    >
      <header className="print:break-inside-avoid">
        <div className="flex items-center gap-3">
          <div className="shrink-0 text-center">
            <SiteImage
              src="/school-site/aleeman-logo.png"
              alt=""
              width={72}
              height={49}
              className="mx-auto h-12 w-auto grayscale print:h-11"
              loading="eager"
            />
            {card.school.motto && <p className="text-[7px] font-semibold uppercase">Motto: {card.school.motto}</p>}
          </div>
          <div className="min-w-0 flex-1">
            {primary ? (
              <div className="flex items-end gap-1.5">
                <span className="text-[44px] leading-none font-black tracking-tight print:text-[34px]">{brand}</span>
                <span className="pb-1 text-[15px] leading-tight font-extrabold uppercase print:text-[12px]">{rest}</span>
              </div>
            ) : (
              <h2 className="text-[19px] leading-tight font-black uppercase print:text-[15px]">{card.school.name}.</h2>
            )}
            {card.school.address && (
              <p className={`px-1.5 py-0.5 text-[10px] font-extrabold uppercase print:text-[8px] ${primary ? "" : BAND}`}>
                {card.school.address}
              </p>
            )}
          </div>
        </div>
        <div className="mt-0.5 flex items-end justify-between gap-3">
          <div className="text-center">
            <h3 className="text-[15px] leading-none font-black uppercase print:text-[12px]">Report card</h3>
            <p className="text-[8px] font-bold uppercase">{LEVEL[code]}</p>
          </div>
          <p className="text-[13px] font-extrabold uppercase print:text-[10px]">
            Term <span className="font-semibold normal-case underline">{card.period.label}</span> &nbsp; Session{" "}
            <span className="font-semibold normal-case underline">{card.period.session}</span>
          </p>
        </div>
      </header>

      {card.preview && !card.allPublished && (
        <p role="note" className="mt-2 rounded border border-black p-1.5 text-center text-xs font-semibold print:hidden">
          Preview: some of these results are not published yet, so this is not the card parents will see.
        </p>
      )}

      <dl className="mt-1 grid grid-cols-2 gap-x-4">
        <div className="col-span-2">
          <Field label="Name">{card.student.name}</Field>
        </div>
        <Field label="Date of birth">{longDate(card.student.dateOfBirth)}</Field>
        <Field label="Sex">{card.blank ? "—" : card.student.gender === "FEMALE" ? "Female" : "Male"}</Field>
        <Field label="Class">{card.class ? classText(card.class, card.layout?.options?.classArm === true) : "—"}</Field>
        <Field label="No in class">{dash(s.classSize)}</Field>
        <Field label="Position in class">{s.position === null ? "—" : ordinal(s.position)}</Field>
        <Field label="No of times absent">{dash(att?.timesAbsent.value)}</Field>
      </dl>

      <section aria-label="Attendance" className="mt-2 print:break-inside-avoid">
        <table className="w-full border-collapse text-center">
          <caption className="sr-only">Attendance</caption>
          <thead>
            <tr className={HEAD}>
              <th scope="col" className={CELL}>
                Times school opened
              </th>
              <th scope="col" className={CELL}>
                Times present
              </th>
              {primary && (
                <>
                  <th scope="col" className={CELL}>
                    This term starts on
                  </th>
                  <th scope="col" className={CELL}>
                    Next term starts on
                  </th>
                  <th scope="col" className={CELL}>
                    School closed on
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={`${CELL} font-semibold`}>{dash(att?.timesOpen.value)}</td>
              <td className={`${CELL} font-semibold`}>{dash(att?.timesPresent.value)}</td>
              {primary && (
                <>
                  <td className={CELL}>{longDate(card.dates?.termStarts)}</td>
                  <td className={CELL}>{longDate(card.dates?.nextTermStarts)}</td>
                  <td className={CELL}>{longDate(card.dates?.schoolClosed)}</td>
                </>
              )}
            </tr>
          </tbody>
        </table>
      </section>

      {card.subjects.length === 0 && !card.notOffered?.length ? (
        <p className="mt-3 rounded border border-dashed border-black p-3 text-center">No published results for this term yet.</p>
      ) : (
        <div
          role="region"
          aria-label="Subjects"
          tabIndex={0}
          className="mt-1 min-h-0 flex-1 overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black print:overflow-visible"
        >
          <table className="h-full w-full min-w-[640px] border-collapse text-center print:min-w-0 print:text-[8px]">
            <caption className="sr-only">Subjects, marks and grades</caption>
            <thead>
              <tr className={HEAD}>
                <th scope="col" className={`${CELL} text-left`}>
                  Subject
                </th>
                <th scope="col" className={CELL}>
                  <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                    Mark obtainable
                  </span>
                </th>
                <th scope="col" className={CELL}>
                  <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                    Continuous assess. score
                  </span>
                </th>
                <th scope="col" className={CELL}>
                  <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                    Exam score
                  </span>
                </th>
                <th scope="col" className={CELL}>
                  <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                    Total ({card.period.label} score)
                  </span>
                </th>
                {earlier.map((t) => (
                  <th key={t.ordinal} scope="col" className={CELL}>
                    {t.label} score
                  </th>
                ))}
                {hasAnnual && earlier.length > 0 && (
                  <>
                    <th scope="col" className={CELL}>
                      <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                        Annual score
                      </span>
                    </th>
                    <th scope="col" className={CELL}>
                      <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                        Annual average in %
                      </span>
                    </th>
                  </>
                )}
                <th scope="col" className={CELL}>
                  <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                    Position
                  </span>
                </th>
                {secondary && (
                  <th scope="col" className={CELL}>
                    <span className="inline-block h-[22mm] [writing-mode:vertical-rl] rotate-180 whitespace-nowrap print:h-[20mm]">
                      Grade
                    </span>
                  </th>
                )}
                <th scope="col" className={CELL}>
                  Teacher&apos;s remark
                </th>
                <th scope="col" className={CELL}>
                  Signature
                </th>
              </tr>
            </thead>
            <tbody>
              {card.subjects.map((x) => (
                <tr key={x.subjectId}>
                  <th scope="row" className={`${CELL} text-left font-semibold`}>
                    {x.name}
                  </th>
                  <td className={CELL}>{fmt(x.max)}</td>
                  <td className={CELL}>{mark(x.caTotal)}</td>
                  <td className={CELL}>{mark(x.exam)}</td>
                  <td className={`${CELL} font-bold`}>{mark(x.total)}</td>
                  {earlier.map((t) => {
                    const v = x.termScores?.find((y) => y.ordinal === t.ordinal)?.total;
                    return (
                      <td key={t.ordinal} className={CELL}>
                        {v === null || v === undefined ? "—" : fmt(v)}
                      </td>
                    );
                  })}
                  {hasAnnual && earlier.length > 0 && (
                    <>
                      <td className={CELL}>{x.annual === null || x.annual === undefined ? "—" : fmt(x.annual)}</td>
                      <td className={CELL}>{x.annualAverage === null || x.annualAverage === undefined ? "—" : fmt(x.annualAverage)}</td>
                    </>
                  )}
                  <td className={CELL}>{x.position === null || x.position === undefined ? "—" : ordinal(x.position)}</td>
                  {secondary && <td className={`${CELL} font-bold`}>{x.gradeLetter}</td>}
                  <td className={CELL}>{x.gradeRemark}</td>
                  <td className={`${CELL} min-w-12 print:min-w-8`} />
                </tr>
              ))}
              {/* Optional subjects this pupil was not offered (task 0148): named, with no figures, and not in the total. */}
              {card.notOffered?.map((n) => (
                <tr key={n.subjectId}>
                  <th scope="row" className={`${CELL} text-left font-semibold`}>
                    {n.name}
                  </th>
                  <td className={CELL} colSpan={4 + afterTotal}>
                    Not offered
                  </td>
                </tr>
              ))}
              <tr className={`${TINT} font-bold`}>
                <th scope="row" className={`${CELL} text-left`}>
                  TOTAL
                </th>
                <td className={CELL}>{fmt(sumOf((x) => x.max))}</td>
                <td className={CELL}>{mark(sumOf((x) => x.caTotal))}</td>
                <td className={CELL}>{mark(sumOf((x) => x.exam))}</td>
                <td className={CELL}>{mark(s.totalScore)}</td>
                <td className={CELL} colSpan={afterTotal} />
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className={`mt-1 rounded px-2 py-1 text-center font-bold uppercase ${HEAD}`}>
        Total average score in percentage: {s.average === null ? "—" : `${fmt(s.average)}%`}
      </p>

      <section
        aria-label={primary ? "Skills and domains" : "Character and practical skills"}
        className="mt-2 grid gap-2 sm:grid-cols-2 print:grid-cols-2"
      >
        {card.traits?.map((g) => (
          <div key={g.id} className="print:break-inside-avoid">
            <table className="w-full border-collapse">
              <caption className={`px-2 py-0.5 text-left font-bold tracking-wide uppercase ${BAND}`}>{g.title}</caption>
              <thead>
                <tr className={HEAD}>
                  <th scope="col" className={`${CELL} text-left`}>
                    Trait
                  </th>
                  {primary ? (
                    [5, 4, 3, 2, 1].map((n) => (
                      <th key={n} scope="col" className={`${CELL} w-5 text-center`}>
                        {n}
                      </th>
                    ))
                  ) : (
                    <th scope="col" className={`${CELL} w-12 text-center`}>
                      Rating
                    </th>
                  )}
                  {g.showSign && (
                    <th scope="col" className={`${CELL} w-12 text-center`}>
                      Sign
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {g.traits.map((t) => (
                  <tr key={t.id}>
                    <th scope="row" className={`${CELL} text-left font-medium`}>
                      {t.name}
                    </th>
                    {primary ? (
                      [5, 4, 3, 2, 1].map((n) => (
                        <td key={n} className={`${CELL} text-center font-bold`}>
                          {t.rating === n ? "✓" : ""}
                        </td>
                      ))
                    ) : (
                      <td className={`${CELL} text-center font-bold`}>{t.rating ?? ""}</td>
                    )}
                    {g.showSign && <td className={CELL} />}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
      {card.traits && card.traits.length > 0 && (
        <p className={`mt-1 rounded px-2 py-1 ${TINT}`}>
          <span className="font-bold">Scale:</span> {scaleLine}
        </p>
      )}

      {secondary && card.legend.length > 0 && (
        <p className="mt-2 print:mt-1 print:break-inside-avoid">
          <span className="font-bold">Grading:</span> {legendLine(card.legend, code === "SENIOR" ? "ranges" : "names")}
        </p>
      )}

      <section aria-label="Comments" className="mt-2 grid gap-2 sm:grid-cols-2 print:grid-cols-2">
        <div className="rounded border border-black p-2 print:break-inside-avoid print:p-1">
          <h3 className="font-bold uppercase">{primary ? "Class teacher's comment" : "Class teacher's report"}</h3>
          <p className="min-h-8 whitespace-pre-line print:min-h-5">{card.remarks.teacher ?? ""}</p>
          <SignLine label="Signature" note="Date">
            {card.signatures?.teacher && <SignatureImage kind="TEACHER" signature={card.signatures.teacher} />}
          </SignLine>
        </div>
        <div className="rounded border border-black p-2 print:break-inside-avoid print:p-1">
          <h3 className="font-bold uppercase">
            {primary ? "Headmaster / head mistress comment" : "Principal's report"}
            {card.school.principal ? ` (${card.school.principal})` : ""}
          </h3>
          <p className="min-h-8 whitespace-pre-line print:min-h-5">{card.remarks.principal ?? ""}</p>
          <SignLine label="Signature" note="Date">
            {(card.signatures?.principal || card.signatures?.stamp) && (
              <>
                {card.signatures.principal && <SignatureImage kind="PRINCIPAL" signature={card.signatures.principal} />}
                {card.signatures.stamp && <SignatureImage kind="STAMP" signature={card.signatures.stamp} />}
              </>
            )}
          </SignLine>
        </div>
        {primary && (
          <div className="rounded border border-black p-2 sm:col-span-2 print:col-span-2 print:break-inside-avoid print:p-1">
            <h3 className="font-bold uppercase">Parent&apos;s / guardian&apos;s comment</h3>
            <div className="h-8 print:h-3" />
            <SignLine label="Signature" note="Date" />
          </div>
        )}
      </section>

      {secondary && (
        <p className={`mt-2 rounded px-2 py-1 text-center font-bold uppercase ${HEAD}`}>
          Next term begins: {longDate(card.dates?.nextTermStarts)}
        </p>
      )}

      {card.layout?.options?.verifyLinks && card.subjects.some((x) => x.verificationToken) && (
        <section
          aria-label="Verification"
          className="mt-2 border-t border-black pt-1 text-[10px] print:mt-1 print:break-inside-avoid print:text-[6px] print:leading-[7px]"
        >
          <h3 className="font-semibold">Verify these results</h3>
          <ul className="space-y-0.5 break-all print:columns-2 print:gap-x-3 print:space-y-0">
            {card.subjects
              .filter((x) => x.verificationToken)
              .map((x) => (
                <li key={x.subjectId} className="print:break-inside-avoid">
                  {x.name}: {origin}/verify/{x.verificationToken}
                </li>
              ))}
          </ul>
        </section>
      )}
    </article>
  );
}
