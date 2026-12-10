"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { EntryPanel } from "@/components/results/EntryPanel";
import { DepartmentReviewPanel } from "@/components/results/DepartmentReviewPanel";
import { ReviewPanel } from "@/components/results/ReviewPanel";
import { CardsPanel } from "@/components/results/CardsPanel";
import { BroadsheetPanel } from "@/components/results/BroadsheetPanel";
import { TemplatesPanel } from "@/components/results/TemplatesPanel";
import { SchoolTemplatesPanel } from "@/components/results/SchoolTemplatesPanel";
import { ReportSignaturesPanel } from "@/components/signatures/ReportSignaturesPanel";
import { ReportCardOptionsPanel } from "@/components/settings/ReportCardOptionsPanel";
import type { BranchChoice } from "@/components/academics/common";
import { ResultsFigures } from "@/components/results/ResultsFigures";
import { useBranchSelection } from "@/components/ui/useBranchSelection";
import { useTabParam } from "@/components/ui/useTabParam";

// The Results page's sections behind one tab list (Slice P2d), the same ARIA tabs pattern as Academics: Left/Right/Home/End move between tabs, only the active
// section is mounted. Review is for administrators and for approvers (task 0039); a teacher sees Enter marks and Report cards. Presentation only - the results APIs decide
// who may do what.
export function ResultsSections({
  branches,
  isAdmin,
  isSuperAdmin = false,
  canViewBroadsheet = false,
  initialTab,
  initialArmId,
  initialSubjectId,
  initialStudentId,
}: {
  branches: BranchChoice[];
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  canViewBroadsheet?: boolean;
  /// From a class page's link (task 0139).
  initialTab?: string;
  initialArmId?: string;
  initialSubjectId?: string;
  initialStudentId?: string;
}) {
  const adminBranches = branches.filter((b) => b.canEdit);
  const sections = [
    { id: "enter", label: "Enter marks" },
    ...(isAdmin || branches.some((b) => b.canApprove) ? [{ id: "review", label: "Review" }] : []),
    ...(branches.some((b) => b.headReview) ? [{ id: "department", label: "Department review" }] : []),
    { id: "cards", label: "Report cards" },
    ...(canViewBroadsheet ? [{ id: "broadsheet", label: "Broadsheet" }] : []),
    // Which result template each class uses (task 0116): administrators of at least one branch.
    ...(adminBranches.length > 0 ? [{ id: "templates", label: "Templates" }] : []),
    // The report cards the whole school shares (task 0120): a superadmin only.
    ...(isSuperAdmin ? [{ id: "school-templates", label: "School templates" }] : []),
  ];
  // The open tab is kept in the address as `?tab=` (task 0174, the same as Academics): a reload, a bookmark, and a link sent to a colleague land on the same tab. A name this person has no tab for
  // (an old link, a tab they may not see) opens the first tab, or the one a class page's link asked for when they have it.
  const [active, setActive] = useTabParam(
    sections.map((s) => s.id),
    (sections.find((s) => s.id === initialTab) ?? sections[0]).id,
  );
  const [selectedBranchId, setSelectedBranchId] = useBranchSelection(branches, { fallback: (adminBranches[0] ?? branches[0]).id });
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  // Moves when marks or schemes change on this screen, so the figures above the tabs are counted again.
  const [changes, setChanges] = useState(0);
  const changed = () => setChanges((v) => v + 1);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = sections.findIndex((s) => s.id === active);
    const n = sections.length;
    const next =
      event.key === "ArrowRight"
        ? (at + 1) % n
        : event.key === "ArrowLeft"
          ? (at - 1 + n) % n
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? n - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setActive(sections[next].id);
    refs.current[sections[next].id]?.focus();
  }

  return (
    <div className="space-y-6">
      <ResultsFigures
        branchId={selectedBranchId}
        branchName={branches.length > 1 ? (branches.find((b) => b.id === selectedBranchId)?.name ?? null) : null}
        version={`${active}:${changes}`}
      />
      <div
        role="tablist"
        aria-label="Results sections"
        onKeyDown={onKeyDown}
        className="-mx-1 flex gap-1 print:hidden overflow-x-auto border-b border-line px-1"
      >
        {sections.map((s) => (
          <button
            key={s.id}
            ref={(el) => {
              refs.current[s.id] = el;
            }}
            type="button"
            role="tab"
            id={`rtab-${s.id}`}
            aria-selected={active === s.id}
            aria-controls={`rpanel-${s.id}`}
            tabIndex={active === s.id ? 0 : -1}
            onClick={() => setActive(s.id)}
            className={`min-h-11 flex-1 border-b-2 px-2 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:flex-none sm:px-4 sm:whitespace-nowrap ${
              active === s.id ? "border-brand-strong text-fg" : "border-transparent text-fg-muted hover:text-fg"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`rpanel-${active}`} aria-labelledby={`rtab-${active}`}>
        {active === "enter" && (
          <EntryPanel
            branches={branches}
            selectedBranchId={selectedBranchId}
            onSelectBranch={setSelectedBranchId}
            initialArmId={initialArmId}
            initialSubjectId={initialSubjectId}
            onChanged={changed}
          />
        )}
        {active === "review" && (
          <ReviewPanel branches={branches} selectedBranchId={selectedBranchId} onSelectBranch={setSelectedBranchId} onChanged={changed} />
        )}
        {active === "department" && (
          <DepartmentReviewPanel
            branches={branches}
            selectedBranchId={selectedBranchId}
            onSelectBranch={setSelectedBranchId}
            onChanged={changed}
          />
        )}
        {active === "cards" && (
          <CardsPanel
            branches={branches}
            selectedBranchId={selectedBranchId}
            onSelectBranch={setSelectedBranchId}
            initialArmId={initialArmId}
            initialStudentId={initialStudentId}
          />
        )}
        {active === "broadsheet" && canViewBroadsheet && (
          <BroadsheetPanel
            branches={branches}
            selectedBranchId={selectedBranchId}
            onSelectBranch={setSelectedBranchId}
            initialArmId={initialArmId}
            showOpenPageLink
          />
        )}
        {active === "templates" && (
          <div className="space-y-6">
            <TemplatesPanel branches={adminBranches} initialBranchId={selectedBranchId} />
            {/* Signatures and the stamp printed on the cards (task 0146). */}
            <ReportSignaturesPanel branches={adminBranches.map((b) => ({ id: b.id, name: b.name }))} />
            <ReportCardOptionsPanel branches={adminBranches.map((b) => ({ id: b.id, name: b.name }))} />
          </div>
        )}
        {active === "school-templates" && isSuperAdmin && <SchoolTemplatesPanel />}
      </div>
    </div>
  );
}
