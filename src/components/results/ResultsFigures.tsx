"use client";

import { useEffect, useState, type ReactNode } from "react";
import { getJson } from "@/components/auth/postJson";
import { GradingCards } from "@/components/teaching/GradingCards";
import { Dialog } from "@/components/ui/Dialog";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { scaleSummary, schemeSummary } from "@/lib/academics/grading-summary";
import type { ResultFigures } from "@/lib/academics/results-figures";
import type { Grading } from "@/lib/academics/staff-overview";

// The figures above the tabs of the Results page (task 0140): marks, approvals and report cards for the chosen branch's current term, and the assessment scheme and grade scale in use,
// each opening a window with the details. What was loaded is remembered with its branch, so one branch's figures are never shown under another while the next are on their way.

const CARD = "flex h-full w-full flex-col rounded-2xl border border-line bg-surface p-4 text-left shadow-card sm:p-5";
const OPENS = `${CARD} transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default disabled:hover:bg-surface`;

type Loaded = { branchId: string; figures: ResultFigures | null; grading: Grading[] | null };
type Part = "scheme" | "scale";
const TITLE: Record<Part, string> = { scheme: "Assessment scheme", scale: "Grading scale" };

function Words({ label, value, note, children }: { label: string; value: string; note: string; children?: ReactNode }) {
  return (
    <>
      <span className="text-sm text-fg-muted">{label}</span>
      <span className="text-xl font-bold tracking-tight wrap-break-word text-fg sm:text-2xl">{value}</span>
      {children}
      <span className="mt-1 text-xs wrap-break-word text-fg-muted">{note}</span>
    </>
  );
}

const STAGES_OF: Record<ResultFigures["stagesOf"], string> = {
  branch: "whole branch",
  approving: "classes you approve",
  mine: "your subjects",
};

export function ResultsFigures({ branchId, branchName, version }: { branchId: string; branchName: string | null; version: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [open, setOpen] = useState<Part | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    const query = `branchId=${encodeURIComponent(branchId)}`;
    void Promise.all([
      getJson(`/api/v1/academics/result-sheets/figures?${query}`, stop.signal),
      getJson(`/api/v1/academics/result-sheets/grading?${query}`, stop.signal),
    ]).then(([figures, grading]) => {
      if (stop.signal.aborted) return;
      setLoaded({
        branchId,
        figures: figures.ok ? (figures.data as unknown as { figures: ResultFigures }).figures : null,
        grading: grading.ok ? (grading.data as unknown as { items: Grading[] }).items : null,
      });
    });
    return () => stop.abort();
  }, [branchId, version]); // `version` moves when marks or schemes change on this screen, and with the tab

  const current = loaded?.branchId === branchId ? loaded : null;
  const f = current?.figures ?? null;
  const items = current?.grading ?? null;
  const failed = current !== null && (f === null || items === null);
  const wait = current ? "—" : "…";
  const heading = !f
    ? current
      ? "This term"
      : "Loading this term's figures…"
    : f.term
      ? [f.term.label, f.term.session, branchName].filter(Boolean).join(" · ")
      : "No current term is set, so there is nothing to count yet.";
  const card = (part: Part) => {
    const summary = items ? (part === "scheme" ? schemeSummary(items) : scaleSummary(items)) : { value: wait, note: "" };
    return (
      <li>
        <button type="button" className={OPENS} disabled={!items?.length} aria-haspopup="dialog" onClick={() => setOpen(part)}>
          <Words label={TITLE[part]} value={summary.value} note={summary.note} />
          <span className="mt-auto pt-2 text-xs font-semibold text-brand-fg">View details</span>
        </button>
      </li>
    );
  };

  return (
    <section aria-label="Results at a glance" className="print:hidden">
      <p className="text-sm text-fg-muted">{heading}</p>
      <ul className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <li className={CARD}>
          <Words
            label="Marks entered"
            value={f?.marks ? `${f.marks.entered} of ${f.marks.expected}` : wait}
            note={f?.marks ? (f.everyPair ? "Every class and subject" : "In the subjects you enter") : "No marks for you to enter"}
          >
            {f?.marks && <ProgressBar value={f.marks.entered} max={f.marks.expected} />}
          </Words>
        </li>
        <li className={CARD}>
          <Words
            label="Waiting for approval"
            value={f?.stages ? String(f.stages.submitted) : wait}
            note={f?.stages ? `${f.stages.draft} still in draft · ${STAGES_OF[f.stagesOf]}` : "Nothing to approve"}
          />
        </li>
        <li className={CARD}>
          <Words
            label="Approved or published"
            value={f?.stages ? String(f.stages.approved + f.stages.published) : wait}
            note={f?.stages ? `${f.stages.published} published · ${STAGES_OF[f.stagesOf]}` : "Nothing approved yet"}
          />
        </li>
        <li className={CARD}>
          <Words
            label="Report cards"
            value={f?.reports ? `${f.reports.ready} of ${f.reports.pupils}` : wait}
            note={f?.reports ? "Pupils with published results" : "No class whose cards you read"}
          />
        </li>
        {card("scheme")}
        {card("scale")}
      </ul>
      {failed && (
        <p role="status" className="mt-2 text-sm text-fg-muted">
          Couldn&apos;t load some of these figures. Reload the page to try again.
        </p>
      )}
      <Dialog open={open !== null} onClose={() => setOpen(null)} title={TITLE[open ?? "scheme"]} wide>
        {items && open && <GradingCards items={items} showBranch={false} part={open} />}
      </Dialog>
    </section>
  );
}
