import type { ReactNode } from "react";
import { ArabicReportSheet } from "@/components/results/ArabicReportSheet";
import { isArabicSheet } from "@/lib/results/arabic-sheet";
import { TemplateReportCard, isTemplateLayout } from "@/components/results/TemplateReportCard";
import { classText } from "@/lib/academics/report-card-rules";
import { SignatureImage } from "@/components/signatures/SignatureImage";
import { ScrollRegion } from "@/components/results/ScrollRegion";
import type { CardSignatures } from "@/lib/signatures/rules";
import { columnsToShow, partFor } from "@/lib/results/each-ca";

// The report card as the school hands it out (Slice P2d): school header, student block, the subjects table, summary tiles, remarks, the grading legend and each
// published subject's verification link. Pure presentation of what `GET students/[id]/report-card` returns; it prints cleanly (the shell is hidden by print styles).

export type Card = {
  /// A template preview (task 0160): every score, total, grade, position and remark is left empty.
  blank?: boolean;
  school: { name: string; principal: string | null; motto: string | null; address: string | null; phone: string | null };
  branch: { id: string; name: string };
  student: { id: string; name: string; arabicText?: string | null; admissionNo: string; gender: string; dateOfBirth?: string | null };
  /// `gradeLabel` is the class's optional second name, like "Grade 7" (task 0123).
  class: { group: string; arm: string; gradeLabel?: string | null; arabicText?: string | null; armArabicText?: string | null } | null;
  period: { id: string; label: string; session: string; sessionArabicText?: string | null };
  subjects: {
    subjectId: string;
    name: string;
    arabicText?: string | null;
    caTotal: number;
    /// Each CA of the subject (task 0183): name, what it is marked out of, and the score.
    parts?: { name: string; max: number; score: number }[];
    exam: number;
    total: number;
    max: number;
    percent: number;
    gradeLetter: string;
    gradeRemark: string;
    status: string;
    verificationToken: string | null;
    /// Task 0116: this term's total first, then the earlier terms of the session; the annual figures over them; the pupil's position in this subject.
    termScores?: { ordinal: number; label: string; total: number | null }[];
    annual?: number | null;
    annualAverage?: number | null;
    position?: number | null;
    classSize?: number | null;
  }[];
  /// Task 0116: the trait groups of the pupil's template with their ratings, the attendance block (each number says whether it was entered or read from the register) and the term's dates.
  traits?: { id: string; title: string; showSign: boolean; traits: { id: string; name: string; rating: number | null }[] }[];
  attendance?: Record<"timesOpen" | "timesPresent" | "timesAbsent", { value: number | null; source: "entered" | "register" | null }>;
  dates?: { termStarts: string; schoolClosed: string | null; nextTermStarts: string | null };
  summary: {
    subjectCount: number;
    totalScore: number;
    totalMax: number;
    average: number | null;
    position: number | null;
    classSize: number | null;
  };
  remarks: { teacher: string | null; principal: string | null };
  legend: { min: number; max: number; letter: string; remark: string }[];
  allPublished: boolean;
  preview: boolean;
  /// Signature and stamp images (task 0146), only on a card that may be signed.
  signatures?: CardSignatures | null;
  /// Optional subjects the pupil was not offered (task 0148), when the branch prints them. They count in nothing.
  notOffered?: { subjectId: string; name: string; arabicText: string | null }[];
  layout?: {
    code: string;
    name: string;
    isLegacy?: boolean;
    options?: {
      logo?: boolean;
      signatureLine?: boolean;
      nextTermDate?: boolean;
      classArm?: boolean;
      verifyLinks?: boolean;
      eachCa?: boolean;
    };
  };
};

const fmt = (n: number) => String(Math.round(n * 100) / 100);
const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-line p-3 text-center print:border-black">
      <p className="text-xs tracking-wide text-fg-2 uppercase print:text-black">{label}</p>
      <p className="mt-1 text-lg font-bold text-fg print:text-black">{children}</p>
    </div>
  );
}

export function ReportCard({ card, origin }: { card: Card; origin: string }) {
  // The Arabic report sheets (task 0137) have their own bilingual drawing.
  if (isArabicSheet(card.layout?.code)) return <ArabicReportSheet card={card} origin={origin} />;
  // The school's four printed cards (task 0116) have their own drawing.
  if (isTemplateLayout(card.layout?.code)) return <TemplateReportCard card={card} origin={origin} />;
  const s = card.summary;
  const mark = (n: number) => (card.blank ? "" : fmt(n));
  // "Show each CA" (task 0183): one column per CA in place of the CA total.
  const caCols = columnsToShow(card.layout?.options, card.subjects);
  return (
    <article
      aria-label={`Report card for ${card.student.name}`}
      className="rounded-2xl border border-line bg-surface p-5 text-fg print:border-0 print:bg-white print:p-0 print:text-black"
    >
      <header className="border-b border-line pb-3 text-center print:border-black">
        <h2 className="text-xl font-bold tracking-tight">{card.school.name}</h2>
        {card.school.motto && <p className="text-sm text-fg-muted print:text-black">{card.school.motto}</p>}
        <p className="text-sm text-fg-2 print:text-black">
          {[card.branch.name, card.school.address, card.school.phone].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-2 font-semibold">
          Report card — {card.period.label}, {card.period.session}
        </p>
      </header>

      {card.preview && !card.allPublished && (
        <p
          role="note"
          // A stamped preview says what it is on paper too (task 0181), so it cannot pass for the published card.
          className={`mt-3 rounded-lg border border-line-strong bg-surface-2 p-2 text-center text-sm font-semibold ${card.signatures?.stamp ? "" : "print:hidden"}`}
        >
          Preview: some of these results are not published yet, so this is not the card parents will see.
        </p>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-fg-muted print:text-black">Name</dt>
          <dd className="font-semibold">{card.student.name}</dd>
        </div>
        <div>
          <dt className="text-fg-muted print:text-black">Admission no.</dt>
          <dd className="font-semibold">{card.student.admissionNo}</dd>
        </div>
        <div>
          <dt className="text-fg-muted print:text-black">Class</dt>
          <dd className="font-semibold">{card.class ? classText(card.class, card.layout?.options?.classArm === true) : "—"}</dd>
        </div>
        <div>
          <dt className="text-fg-muted print:text-black">Gender</dt>
          <dd className="font-semibold">{card.blank ? "—" : card.student.gender === "FEMALE" ? "Female" : "Male"}</dd>
        </div>
      </dl>

      {card.subjects.length === 0 && !card.notOffered?.length ? (
        <p className="mt-4 rounded-xl border border-dashed border-line-strong p-4 text-center text-sm text-fg-muted">
          No published results for this term yet.
        </p>
      ) : (
        <ScrollRegion
          label="Subjects"
          wrapperClassName="mt-4"
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <table className="w-full min-w-120 text-left text-sm">
            <caption className="sr-only">Subjects, marks and grades</caption>
            <thead>
              <tr className="text-xs tracking-wide text-fg-2 uppercase print:text-black">
                <th scope="col" className="py-1 pr-3 font-semibold">
                  Subject
                </th>
                {caCols.length > 0 ? (
                  caCols.map((col) => (
                    <th key={col.name} scope="col" className="py-1 pr-3 font-semibold">
                      {col.name}
                      {col.max !== null ? ` (${fmt(col.max)})` : ""}
                    </th>
                  ))
                ) : (
                  <th scope="col" className="py-1 pr-3 font-semibold">
                    CA
                  </th>
                )}
                <th scope="col" className="py-1 pr-3 font-semibold">
                  Exam
                </th>
                <th scope="col" className="py-1 pr-3 font-semibold">
                  Total
                </th>
                <th scope="col" className="py-1 pr-3 font-semibold">
                  %
                </th>
                <th scope="col" className="py-1 pr-3 font-semibold">
                  Grade
                </th>
                <th scope="col" className="py-1 font-semibold">
                  Remark
                </th>
              </tr>
            </thead>
            <tbody>
              {card.subjects.map((x) => (
                <tr key={x.subjectId} className="border-t border-line print:border-black">
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                    {x.name}
                  </th>
                  {caCols.length > 0 ? (
                    caCols.map((col) => {
                      const part = partFor(x, col);
                      return (
                        <td key={col.name} className="py-1.5 pr-3 tabular-nums">
                          {part ? mark(part.score) : "—"}
                        </td>
                      );
                    })
                  ) : (
                    <td className="py-1.5 pr-3 tabular-nums">{mark(x.caTotal)}</td>
                  )}
                  <td className="py-1.5 pr-3 tabular-nums">{mark(x.exam)}</td>
                  <td className="py-1.5 pr-3 font-semibold tabular-nums">{mark(x.total)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{mark(x.percent)}</td>
                  <td className="py-1.5 pr-3 font-bold">{x.gradeLetter}</td>
                  <td className="py-1.5">{x.gradeRemark}</td>
                </tr>
              ))}
              {card.notOffered?.map((n) => (
                <tr key={n.subjectId} className="border-t border-line print:border-black">
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                    {n.name}
                  </th>
                  <td colSpan={5 + Math.max(1, caCols.length)} className="py-1.5 text-fg-muted print:text-black">
                    Not offered
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      {s.subjectCount > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Total">
            {card.blank ? "—" : fmt(s.totalScore)} / {fmt(s.totalMax)}
          </Tile>
          <Tile label="Average">{s.average === null ? "—" : `${fmt(s.average)}%`}</Tile>
          <Tile label="Position">{s.position === null ? "—" : ordinal(s.position)}</Tile>
          <Tile label="In class">{s.classSize ?? "—"}</Tile>
        </div>
      )}

      <section aria-label="Remarks" className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-line p-3 print:border-black">
          <h3 className="text-xs font-semibold tracking-wide text-fg-2 uppercase print:text-black">Teacher&apos;s remark</h3>
          <p className="mt-1 min-h-10 text-sm">{card.remarks.teacher ?? "—"}</p>
        </div>
        <div className="rounded-xl border border-line p-3 print:border-black">
          <h3 className="text-xs font-semibold tracking-wide text-fg-2 uppercase print:text-black">
            Principal&apos;s remark{card.school.principal ? ` (${card.school.principal})` : ""}
          </h3>
          <p className="mt-1 min-h-10 text-sm">{card.remarks.principal ?? "—"}</p>
        </div>
      </section>

      {card.layout?.options?.nextTermDate && (
        <div className="mt-4 rounded-xl border border-line p-3 text-center print:border-black">
          <p className="text-xs font-semibold tracking-wide text-fg-2 uppercase print:text-black">Next Term</p>
          <p className="mt-1 text-sm font-semibold text-fg print:text-black">Resumption date to be announced by the school</p>
        </div>
      )}

      {card.layout?.options?.signatureLine && (
        <section aria-label="Signatures" className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line p-3 print:border-black">
            <h3 className="text-xs font-semibold tracking-wide text-fg-2 uppercase print:text-black">Class Teacher&apos;s Signature</h3>
            {card.signatures?.teacher ? (
              <div className="mt-2 flex items-end justify-center rounded-lg bg-white p-1 print:p-0">
                <SignatureImage kind="TEACHER" signature={card.signatures.teacher} />
              </div>
            ) : (
              <div className="mt-6" />
            )}
            <div className="border-b border-dashed border-line-strong print:border-black" />
            <p className="mt-1 text-right text-xs text-fg-muted print:text-black">Date &amp; Signature</p>
          </div>
          <div className="rounded-xl border border-line p-3 print:border-black">
            <h3 className="text-xs font-semibold tracking-wide text-fg-2 uppercase print:text-black">Principal&apos;s Signature</h3>
            {card.signatures?.principal || card.signatures?.stamp ? (
              <div className="mt-2 flex items-end justify-center gap-3 rounded-lg bg-white p-1 print:p-0">
                {card.signatures.principal && <SignatureImage kind="PRINCIPAL" signature={card.signatures.principal} />}
                {card.signatures.stamp && <SignatureImage kind="STAMP" signature={card.signatures.stamp} />}
              </div>
            ) : (
              <div className="mt-6" />
            )}
            <div className="border-b border-dashed border-line-strong print:border-black" />
            <p className="mt-1 text-right text-xs text-fg-muted print:text-black">Date &amp; Stamp</p>
          </div>
        </section>
      )}

      {card.legend.length > 0 && (
        <p className="mt-4 text-xs text-fg-muted print:text-black">
          <span className="font-semibold">Grading:</span>{" "}
          {card.legend.map((l) => `${l.letter} ${fmt(l.min)}–${fmt(l.max)} ${l.remark}`).join(" · ")}
        </p>
      )}

      {card.layout?.options?.verifyLinks && card.subjects.some((x) => x.verificationToken) && (
        <section
          aria-label="Verification"
          className="mt-4 border-t border-line pt-3 text-xs text-fg-muted print:border-black print:text-black"
        >
          <h3 className="font-semibold">Verify these results</h3>
          <ul className="mt-1 space-y-0.5 break-all">
            {card.subjects
              .filter((x) => x.verificationToken)
              .map((x) => (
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
