import type { ReactNode } from "react";
import { SiteImage } from "@/components/site/SiteImage";
import { TRAIT_SCALE } from "@/lib/results/report-traits-rules";
import { legendLine } from "@/lib/results/grade-legend";
import type { Card } from "@/components/results/ReportCard";
import { SignatureImage } from "@/components/signatures/SignatureImage";
import { classText } from "@/lib/academics/report-card-rules";
import { cardHeader, splitBrand } from "@/lib/results/card-header";
import { SCHOOL } from "@/schools";
import { COMPACT_FROM, columnSum, columnsToShow, partFor } from "@/lib/results/each-ca";
import { ScrollRegion } from "@/components/results/ScrollRegion";

// The school's four printed report cards (task 0116, redrawn in 0165 and 0166): pre-school, basic, junior secondary and senior secondary. One component draws all four from the card's data, so the
// subjects, the trait groups, the grade legend and the dates come from the class's template and the pupil's results, never from a list written here. The order and the wording follow the paper
// cards (header, pupil block, 1. Attendance, 2. the subjects, the trait tables, the comments); the colour is the logo's green. It is drawn as PAPER (white, dark text) in both themes.
//
// Three rules the drawing keeps (0166):
//  - NO CLIPPING. The card is as tall as its content. The PDF (lib/academics/pdf-export.ts) takes a picture of this very drawing at 746 px wide, so nothing here may depend on the screen: widths
//    and columns follow the card's own width (container queries), never the window's, and no height is fixed. More subjects make a taller card; the PDF then cuts it between rows.
//  - PRINT-SAFE. Colours are kept when printing (print-color-adjust). Every figure is black on white or on a very light tint, so a black-and-white print stays legible; white text is only on the
//    dark green.
//  - ONE PLACE FOR THE COLOUR. Change the green here and every part follows.

export const TEMPLATE_LAYOUTS = ["PRESCHOOL", "BASIC", "JUNIOR", "SENIOR"] as const;
export type TemplateLayout = (typeof TEMPLATE_LAYOUTS)[number];
export const isTemplateLayout = (code: string | undefined): code is TemplateLayout =>
  !!code && (TEMPLATE_LAYOUTS as readonly string[]).includes(code);

const EXACT = "[print-color-adjust:exact] [-webkit-print-color-adjust:exact]";
/// The colour, in one place. GREEN is the logo's; the others are lighter and darker steps of it.
const GREEN = {
  band: `bg-[#1a6b5a] text-white ${EXACT}`, // header and table heads: white on the dark green
  head: `bg-[#dcefe9] text-[#0b3b31] ${EXACT}`, // light heads: trait columns, the total row
  tint: `bg-[#f1f8f6] text-black ${EXACT}`, // very light: stripes and boxes
  ink: "text-[#124d41]", // titles and labels
  rule: "border-[#1a6b5a]/55", // thin rules
} as const;
const BAND = GREEN.band;
const HEAD = GREEN.head;
const TINT = GREEN.tint;
const CELL = `border ${GREEN.rule} px-1 py-[2px] align-middle break-words print:px-0.5 print:py-0`;
/// The rows of a trait table that stands beside a much longer one (6 rows beside 13) are taller, as on the paper, so the two sides end together.
const CELL_ROOMY = `border ${GREEN.rule} px-1 py-2 align-middle break-words print:px-0.5 print:py-1`;
/// A column heading that reads upward (the paper's number columns). It wraps in two lines when the words are long, so nothing is cut off.
const UP =
  "mx-auto inline-block max-h-[17mm] [writing-mode:vertical-rl] rotate-180 text-left text-[9.5px] leading-[1.15] font-semibold whitespace-normal print:max-h-[16mm] print:text-[8px]";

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

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`flex min-w-0 items-baseline gap-1.5 border-b border-dotted border-[#1a6b5a] py-[3px] ${wide ? "@xl:col-span-2" : ""}`}>
      <dt className={`shrink-0 text-[9.5px] font-extrabold tracking-wide uppercase ${GREEN.ink}`}>{label}:</dt>
      <dd className="min-w-0 font-semibold break-words">{children}</dd>
    </div>
  );
}

/// "Next term starts on" in the pupil block of EVERY card, nursery to senior (maintainer, 2026-12-09: moved out of the attendance table, "in a more beautifully designed way than the others", then "on one line ... remove the icon so it
/// wouldn't fill more height"). Not a dotted line like the other facts but a small tag on ONE line: the label on a strip of the dark green, the date after it in bold on white. It sits in the block's
/// free corner (after "No of times absent"), is only as wide as its text, and is no taller than the other facts, so it adds nothing to the card's height. A date in September ("30 September 2026") is the longest, and it needs about 255 px: the third column of the block is a little wider than the other two for it (1.35 against 1), which makes it 258 px at the PDF's width.
function NextTerm({ date }: { date: string }) {
  return (
    <div className="my-px flex w-fit max-w-full items-stretch self-center justify-self-start overflow-hidden rounded-md border border-[#1a6b5a] bg-white whitespace-nowrap">
      <dt className={`flex items-center px-1.5 text-[8px] font-extrabold tracking-wide uppercase ${BAND}`}>Next term starts on</dt>
      <dd className="px-1.5 py-px text-[10.5px] leading-tight font-extrabold text-black">{date}</dd>
    </div>
  );
}

/// "2. Cognitive ability" and the later sections: a numbered chip, the title and a rule to the edge, as the paper's section titles are numbered (1. Attendance is drawn level with its table, below).
/// `overlapsBand` (maintainer, 2026-12-09: "to create more vertical space, let 1/3 of the title overlap the top of the green background below it"): the title is drawn on a white tab whose lowest
/// third (about 5 px of its 16) lies over the top of the table's green header, and the table moves up by that and by the gap that used to separate them (10 px in all). The tab is white so the dark
/// title stays legible where it meets the dark green; the header's top left corner is empty (its words sit lower, in the middle), so nothing is covered. The rule stays above the band.
function Section({ n, children, overlapsBand = false }: { n: number; children: ReactNode; overlapsBand?: boolean }) {
  return (
    <h3
      className={`mt-2.5 flex items-center gap-1.5 text-[11.5px] font-black tracking-wide uppercase print:mt-1.5 print:text-[9.5px] ${GREEN.ink} print:break-after-avoid ${overlapsBand ? "relative z-10 -mb-[6px]" : "mb-1"}`}
    >
      <span className={`flex items-center gap-1.5 ${overlapsBand ? `rounded-br-lg bg-white pr-2.5 ${EXACT}` : ""}`}>
        <span className={`grid size-4 place-items-center rounded text-[10px] ${BAND}`}>{n}</span>
        {children}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-[#1a6b5a]/45" />
    </h3>
  );
}

/// A remark: the label in capitals, a colon, and the text straight after it on the same line while there is room (maintainer, 2026-12-09); a longer text wraps under the label as a normal
/// paragraph. With no text the box keeps a little height to write in.
function Remark({ label, text }: { label: string; text: string | null | undefined }) {
  return (
    <p className="min-h-7 whitespace-pre-line print:min-h-4">
      <strong className={`font-bold uppercase ${GREEN.ink}`}>{label}:</strong> {text ?? ""}
    </p>
  );
}

function SignLine({ label, note, children }: { label: string; note: string; children?: ReactNode }) {
  return (
    <div className="mt-1">
      {/* The line to sign on, or the signature images standing on it (task 0146). */}
      <div
        className={`flex items-end justify-center gap-3 border-b border-dashed border-[#1a6b5a] ${children ? "min-h-6" : "h-5 print:h-4"}`}
      >
        {children}
      </div>
      <p className="mt-0.5 flex justify-between text-[9.5px]">
        <span>{label}</span>
        <span>{note}</span>
      </p>
    </div>
  );
}

/// The school's stamp, laid over the foot of the comments (task 0171): on the left, in the middle or on the right, as the school chose. It takes no room, so it can never make the card longer or
/// push it onto a second page, and it lies over the boxes' lines as a stamp does on paper, but under their text (the boxes are positioned, so they are painted after it): a remark stays crisp
/// where the stamp's ink shows through between the letters. It is as tall as the school's size says but never taller than the comments themselves, so a page break (which falls at the edge of
/// this block) can never cut through it.
///
/// Five places, equally spaced (maintainer, 2026-12-09): the stamp's left edge stands at 0, 1/4, 1/2, 3/4 and all of the free room (the block's width less the stamp's own). A margin of that
/// fraction of the block's width, moved back by the same fraction of the stamp's width, does it for a stamp of any size. The stamp's own box is kept whole (it does not shrink) and the box is
/// as tall as the block, so the picture is capped by the block's height; and never wider than the block either (a wide stamp on a phone is shrunk to fit, not pushed past the card's edge).
const STAMP_PLACE = {
  LEFT: "",
  LEFT_MIDDLE: "ml-[25%] -translate-x-1/4",
  MIDDLE: "ml-[50%] -translate-x-1/2",
  RIGHT_MIDDLE: "ml-[75%] -translate-x-3/4",
  RIGHT: "ml-[100%] -translate-x-full",
} as const;

function StampOverlay({ signatures, primary }: { signatures: NonNullable<Card["signatures"]>; primary: boolean }) {
  if (!signatures.stamp) return null;
  const chosen = signatures.stampPosition ?? "AUTO";
  // Automatic: over the headmaster's box in the middle of the three on a nursery or primary card, over the principal's box on the right of the two on a secondary one.
  const place = chosen === "AUTO" ? (primary ? "MIDDLE" : "RIGHT") : chosen;
  return (
    <div className="pointer-events-none absolute inset-0 flex px-3 pb-3">
      <div className={`flex h-full max-w-full shrink-0 items-end ${STAMP_PLACE[place]}`}>
        <SignatureImage kind="STAMP" signature={signatures.stamp} />
      </div>
    </div>
  );
}

type Group = NonNullable<Card["traits"]>[number];

export function TemplateReportCard({ card, origin }: { card: Card; origin: string }) {
  const code = card.layout?.code as TemplateLayout;
  const primary = code === "PRESCHOOL" || code === "BASIC";
  const secondary = !primary;
  const header = cardHeader(card.school, primary);
  const { brand, rest } = splitBrand(header.name);
  const s = card.summary;
  const mark = (n: number) => (card.blank ? "" : fmt(n));
  const terms = card.subjects[0]?.termScores ?? [];
  const earlier = terms.slice(1); // the current term is the first
  const sumOf = (pick: (x: Card["subjects"][number]) => number) => card.subjects.reduce((n, x) => n + pick(x), 0);
  const att = card.attendance;
  const scaleLine = TRAIT_SCALE.map((t) => `${t.rating} ${t.label}`).join(" · ");
  const hasAnnual = card.subjects.some((x) => x.annual !== null && x.annual !== undefined);
  // "Show each CA" (task 0183): one column for every CA in place of the CA total, when the template says so and the card carries the parts.
  const caCols = columnsToShow(card.layout?.options, card.subjects);
  const each = caCols.length > 0;
  const caCell = caCols.length >= COMPACT_FROM ? `${CELL} text-[10px] print:text-[8px]` : CELL;
  const tableWidth =
    !each || caCols.length <= 2
      ? "min-w-[640px]"
      : caCols.length <= 4
        ? "min-w-[760px]"
        : caCols.length <= 7
          ? "min-w-[900px]"
          : "min-w-[1040px]";
  /// How many columns follow the total: the earlier terms, the annual figures, position, grade, remark and signature.
  const afterTotal = Math.max(1, earlier.length + (hasAnnual && earlier.length > 0 ? 2 : 0) + 1 + (secondary ? 1 : 0) + 2);

  // The trait tables stand in two columns, as on the paper. Each group goes under the shorter column so the two sides end near each other (6 rows beside 13 on the pre-school and basic cards);
  // the order inside a column is the template's.
  const columns: Group[][] = [[], []];
  const weight = [0, 0];
  for (const g of card.traits ?? []) {
    const at = weight[0] <= weight[1] ? 0 : 1;
    columns[at].push(g);
    weight[at] += g.traits.length + 2;
  }
  const scaleAt = weight[0] <= weight[1] ? 0 : 1;
  const scale = (
    <p className={`rounded px-2 py-1 text-[10.5px] ${TINT} border ${GREEN.rule}`}>
      <span className="font-bold">Scale:</span> {scaleLine}
    </p>
  );

  return (
    <article
      aria-label={`Report card for ${card.student.name}`}
      data-report-template={code}
      className="@container mx-auto flex max-w-[210mm] flex-col overflow-hidden rounded-xl border border-[#1a6b5a] bg-white text-[11px] leading-snug text-black print:max-w-none print:rounded-none print:border-0 print:text-[10px] print:leading-tight"
    >
      <header data-pdf-keep className={`${BAND} print:break-inside-avoid`}>
        <div className="flex items-center gap-3 px-3 pt-2.5 pb-2">
          {/* A school with neither a logo nor a motto yet has no white box (task 0196). */}
          {(SCHOOL.logo || header.motto) && (
            <div className="shrink-0 rounded-lg bg-white px-1.5 pt-1 pb-0.5 text-center text-[#124d41]">
              {SCHOOL.logo && (
                <SiteImage
                  src={SCHOOL.logo.src}
                  alt=""
                  width={72}
                  height={Math.round((72 * SCHOOL.logo.height) / SCHOOL.logo.width)}
                  className="mx-auto h-11 w-auto print:h-10"
                  loading="eager"
                />
              )}
              {header.motto && <p className="text-[6.5px] leading-tight font-bold uppercase">Motto: {header.motto}</p>}
            </div>
          )}
          <div className="min-w-0 flex-1">
            {primary ? (
              <div className="flex flex-wrap items-end gap-x-2">
                <span className="text-[38px] leading-none font-black tracking-tight print:text-[30px]">{brand}</span>
                <span className="pb-0.5 text-[14px] leading-tight font-extrabold uppercase print:text-[11px]">{rest}</span>
              </div>
            ) : (
              <h2 className="text-[18px] leading-tight font-black uppercase print:text-[14px]">{header.name}.</h2>
            )}
            {/* The address sits directly under the school's name, inside the band (maintainer, 2026-12-09). */}
            {header.address && (
              <p className="mt-1 text-[10px] leading-snug font-semibold tracking-wide uppercase print:text-[7.5px]">{header.address}</p>
            )}
          </div>
        </div>
      </header>

      <div className="px-3 pb-3 print:px-0 print:pb-0">
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div className="flex items-baseline gap-2">
            <h3 className={`text-[17px] leading-none font-black tracking-wide uppercase print:text-[13px] ${GREEN.ink}`}>Report card</h3>
            <p className="text-[9px] font-bold uppercase">{LEVEL[code]}</p>
          </div>
          <p className={`flex flex-wrap items-baseline gap-x-3 text-[12px] font-extrabold uppercase print:text-[10px] ${GREEN.ink}`}>
            <span>
              Term{" "}
              <span className="rounded border border-[#1a6b5a]/50 bg-[#f1f8f6] px-1.5 font-semibold text-black normal-case">
                {card.period.label}
              </span>
            </span>
            <span>
              Session{" "}
              <span className="rounded border border-[#1a6b5a]/50 bg-[#f1f8f6] px-1.5 font-semibold text-black normal-case">
                {card.period.session}
              </span>
            </span>
          </p>
        </div>

        {card.preview && !card.allPublished && (
          <p
            role="note"
            className={`mt-2 rounded border border-[#1a6b5a] p-1.5 text-center text-xs font-semibold ${card.signatures?.stamp ? "" : "print:hidden"}`}
          >
            Preview: some of these results are not published yet, so this is not the card parents will see.
          </p>
        )}

        <dl
          data-pdf-keep
          className={`mt-1.5 grid grid-cols-1 gap-x-5 rounded-lg border ${GREEN.rule} ${TINT} px-3 py-1 @xl:grid-cols-2 @2xl:grid-cols-[1fr_1fr_1.35fr]`}
        >
          <Field label="Name" wide>
            {card.student.name}
          </Field>
          <Field label="Date of birth">{longDate(card.student.dateOfBirth)}</Field>
          <Field label="Sex">{card.blank ? "—" : card.student.gender === "FEMALE" ? "Female" : "Male"}</Field>
          <Field label="Class">{card.class ? classText(card.class, card.layout?.options?.classArm === true) : "—"}</Field>
          <Field label="No in class">{dash(s.classSize)}</Field>
          <Field label="Position in class">{s.position === null ? "—" : ordinal(s.position)}</Field>
          <Field label="No of times absent">{dash(att?.timesAbsent.value)}</Field>
          <NextTerm date={longDate(card.dates?.nextTermStarts)} />
        </dl>

        {/* The title stands level with its table, to the left of it (maintainer, 2026-12-09); on a narrow card (a phone) it is above the table with its rule, as the other titles are. */}
        <section
          aria-label="Attendance"
          data-pdf-keep
          className="mt-2.5 flex flex-col gap-1 @2xl:flex-row @2xl:items-center @2xl:gap-3 print:mt-1.5 print:break-inside-avoid"
        >
          <h3
            className={`flex items-center gap-1.5 text-[11.5px] font-black tracking-wide uppercase @2xl:shrink-0 print:text-[9.5px] ${GREEN.ink}`}
          >
            <span className={`grid size-4 place-items-center rounded text-[10px] ${BAND}`}>1</span>
            Attendance
            <span aria-hidden="true" className="h-px flex-1 bg-[#1a6b5a]/45 @2xl:hidden" />
          </h3>
          <div className="min-w-0 flex-1 overflow-x-auto">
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
                      <td className={CELL}>{longDate(card.dates?.schoolClosed)}</td>
                    </>
                  )}
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <Section n={2} overlapsBand={card.subjects.length > 0 || Boolean(card.notOffered?.length)}>
          {primary ? "Cognitive ability" : "Performance in subjects"}
        </Section>
        {card.subjects.length === 0 && !card.notOffered?.length ? (
          <p className={`rounded border border-dashed ${GREEN.rule} p-3 text-center`}>No published results for this term yet.</p>
        ) : (
          <ScrollRegion
            label="Subjects"
            hintClassName="text-black/70"
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1a6b5a] print:overflow-visible"
          >
            <table className={`w-full ${tableWidth} border-collapse text-center print:min-w-0 print:text-[9.5px]`}>
              <caption className="sr-only">Subjects, marks and grades</caption>
              <thead>
                <tr className={`${BAND} print:break-inside-avoid`}>
                  <th scope="col" className={`${CELL} text-left`}>
                    Subject
                  </th>
                  <th scope="col" className={CELL}>
                    <span className={UP}>Mark obtainable</span>
                  </th>
                  {each ? (
                    caCols.map((col) => (
                      <th key={col.name} scope="col" className={caCell}>
                        <span className={UP}>
                          {col.name}
                          {col.max !== null ? ` (${fmt(col.max)})` : ""}
                        </span>
                      </th>
                    ))
                  ) : (
                    <th scope="col" className={CELL}>
                      <span className={UP}>CA score</span>
                    </th>
                  )}
                  <th scope="col" className={CELL}>
                    <span className={UP}>Exam score</span>
                  </th>
                  <th scope="col" className={CELL}>
                    <span className={UP}>Total ({card.period.label} score)</span>
                  </th>
                  {earlier.map((t) => (
                    <th key={t.ordinal} scope="col" className={CELL}>
                      <span className={UP}>{t.label} score</span>
                    </th>
                  ))}
                  {hasAnnual && earlier.length > 0 && (
                    <>
                      <th scope="col" className={CELL}>
                        <span className={UP}>Annual score</span>
                      </th>
                      <th scope="col" className={CELL}>
                        <span className={UP}>
                          Annual
                          <br />
                          average
                          <br />
                          in&nbsp;%
                        </span>
                      </th>
                    </>
                  )}
                  <th scope="col" className={CELL}>
                    <span className={UP}>Position</span>
                  </th>
                  {secondary && (
                    <th scope="col" className={CELL}>
                      <span className={UP}>Grade</span>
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
                {card.subjects.map((x, i) => (
                  <tr key={x.subjectId} className={`print:break-inside-avoid ${i % 2 === 1 ? TINT : ""}`}>
                    <th scope="row" className={`${CELL} text-left font-semibold`}>
                      {x.name}
                    </th>
                    <td className={CELL}>{fmt(x.max)}</td>
                    {each ? (
                      caCols.map((col) => {
                        const part = partFor(x, col);
                        return (
                          <td key={col.name} className={caCell}>
                            {part ? mark(part.score) : "—"}
                          </td>
                        );
                      })
                    ) : (
                      <td className={CELL}>{mark(x.caTotal)}</td>
                    )}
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
                  <tr key={n.subjectId} className="print:break-inside-avoid">
                    <th scope="row" className={`${CELL} text-left font-semibold`}>
                      {n.name}
                    </th>
                    <td className={`${CELL} italic`} colSpan={3 + Math.max(1, caCols.length) + afterTotal}>
                      Not offered
                    </td>
                  </tr>
                ))}
                <tr className={`${HEAD} font-bold print:break-inside-avoid`}>
                  <th scope="row" className={`${CELL} text-left`}>
                    TOTAL
                  </th>
                  <td className={CELL}>{fmt(sumOf((x) => x.max))}</td>
                  {each ? (
                    caCols.map((col) => {
                      const sum = columnSum(card.subjects, col);
                      return (
                        <td key={col.name} className={caCell}>
                          {card.blank ? "" : sum === null ? "—" : fmt(sum)}
                        </td>
                      );
                    })
                  ) : (
                    <td className={CELL}>{mark(sumOf((x) => x.caTotal))}</td>
                  )}
                  <td className={CELL}>{mark(sumOf((x) => x.exam))}</td>
                  <td className={CELL}>{mark(s.totalScore)}</td>
                  {/* The average stands in the long empty cell beside the totals (maintainer, 2026-12-09), which gives the card its own line back: the label, then the figure as a small white tag, aligned to the right. */}
                  <td className={CELL} colSpan={afterTotal}>
                    <span className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-right text-[9px] tracking-wide uppercase">
                      <span>Total average score in percentage:</span>
                      <strong
                        className={`rounded border ${GREEN.rule} bg-white px-1.5 py-px text-[11px] leading-tight font-extrabold text-black print:text-[10px]`}
                      >
                        {s.average === null ? "—" : `${fmt(s.average)}%`}
                      </strong>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </ScrollRegion>
        )}

        {card.traits && card.traits.length > 0 && (
          <>
            <section
              data-pdf-keep
              aria-label={primary ? "Skills and domains" : "Character and practical skills"}
              className="mt-2.5 grid grid-cols-1 gap-2 @xl:grid-cols-2 print:mt-1.5"
            >
              {columns.map((col, ci) => {
                const cell = weight[ci] < weight[1 - ci] * 0.65 ? CELL_ROOMY : CELL;
                return (
                  <div key={ci} className="flex min-w-0 flex-col gap-2 empty:hidden">
                    {col.map((g) => (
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
                            {g.traits.map((t, ti) => (
                              <tr key={t.id} className={ti % 2 === 1 ? TINT : ""}>
                                <th scope="row" className={`${cell} text-left font-medium`}>
                                  {t.name}
                                </th>
                                {primary ? (
                                  [5, 4, 3, 2, 1].map((n) => (
                                    <td key={n} className={`${cell} text-center font-bold ${GREEN.ink}`}>
                                      {t.rating === n ? "✓" : ""}
                                    </td>
                                  ))
                                ) : (
                                  <td className={`${cell} text-center font-bold`}>{t.rating ?? ""}</td>
                                )}
                                {g.showSign && <td className={cell} />}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                    {primary && ci === scaleAt && scale}
                  </div>
                );
              })}
            </section>
            {secondary && <div className="mt-1.5">{scale}</div>}
          </>
        )}

        {secondary && card.legend.length > 0 && (
          <p className={`mt-1.5 rounded border ${GREEN.rule} px-2 py-1 print:break-inside-avoid`}>
            <span className={`font-bold ${GREEN.ink}`}>Grading:</span> {legendLine(card.legend, code === "SENIOR" ? "ranges" : "names")}
          </p>
        )}

        <section
          data-pdf-keep
          aria-label="Comments"
          className={`relative mt-2.5 grid grid-cols-1 gap-2 print:mt-1.5 ${primary ? "@2xl:grid-cols-3" : "@xl:grid-cols-2"}`}
        >
          {card.signatures?.stamp && <StampOverlay signatures={card.signatures} primary={primary} />}
          <div
            className={`relative flex flex-col justify-between rounded border border-l-4 ${GREEN.rule} border-l-[#1a6b5a] p-2 print:break-inside-avoid print:p-1`}
          >
            <Remark label={primary ? "Class teacher's comment" : "Class teacher's report"} text={card.remarks.teacher} />
            <SignLine label="Signature" note="Date">
              {card.signatures?.teacher && <SignatureImage kind="TEACHER" signature={card.signatures.teacher} />}
            </SignLine>
          </div>
          <div
            className={`relative flex flex-col justify-between rounded border border-l-4 ${GREEN.rule} border-l-[#1a6b5a] p-2 print:break-inside-avoid print:p-1`}
          >
            <Remark
              label={`${primary ? "Headmaster / head mistress comment" : "Principal's report"}${card.school.principal ? ` (${card.school.principal})` : ""}`}
              text={card.remarks.principal}
            />
            <SignLine label="Signature" note="Date">
              {card.signatures?.principal && <SignatureImage kind="PRINCIPAL" signature={card.signatures.principal} />}
            </SignLine>
          </div>
          {primary && (
            <div
              className={`relative flex flex-col justify-between rounded border border-l-4 ${GREEN.rule} border-l-[#1a6b5a] p-2 print:break-inside-avoid print:p-1`}
            >
              <Remark label="Parent's / guardian's comment" text={null} />
              <SignLine label="Signature" note="Date" />
            </div>
          )}
        </section>

        {card.layout?.options?.verifyLinks && card.subjects.some((x) => x.verificationToken) && (
          <section
            aria-label="Verification"
            className={`mt-2 border-t ${GREEN.rule} pt-1 text-[10px] print:mt-1 print:break-inside-avoid print:text-[6px] print:leading-[7px]`}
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
      </div>
    </article>
  );
}
