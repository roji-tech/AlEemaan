"use client";

import { BroadsheetPanel } from "@/components/results/BroadsheetPanel";
import type { BranchChoice } from "@/components/academics/common";
import { useBranchSelection } from "@/components/ui/useBranchSelection";

/// The broadsheet's own page (`/results/broadsheet`). The branch is the shared choice every other page uses (task 0174): choosing one rewrites the address (`?branch=`), remembers it, and the sheets
/// of the new branch load. Before, the page handed the panel a fixed branch and no way to change it, so the selector did nothing (maintainer, 2026-12-09).
/// The session, term and classes of a link belong to the branch that link named: another branch starts from its own defaults, and the address no longer carries them.
export function BroadsheetFullPage({
  branches,
  initialBranchId,
  initialSessionId,
  initialPeriodId,
  initialArmId,
}: {
  branches: BranchChoice[];
  initialBranchId: string;
  initialSessionId?: string;
  initialPeriodId?: string;
  initialArmId?: string;
}) {
  const [branchId, chooseBranch] = useBranchSelection(branches, { initial: initialBranchId });
  const fromLink = branchId === initialBranchId;

  function onSelectBranch(id: string) {
    chooseBranch(id);
    const next = new URL(window.location.href);
    for (const key of ["session", "period", "arm"]) next.searchParams.delete(key);
    window.history.replaceState(null, "", `${next.pathname}${next.search}`);
  }

  return (
    <BroadsheetPanel
      branches={branches}
      selectedBranchId={branchId}
      onSelectBranch={onSelectBranch}
      initialSessionId={fromLink ? initialSessionId : undefined}
      initialPeriodId={fromLink ? initialPeriodId : undefined}
      initialArmId={fromLink ? initialArmId : undefined}
    />
  );
}
