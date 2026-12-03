"use client";

import { useEffect, useState } from "react";
import { getJson } from "@/components/auth/postJson";
import { GradingCards } from "@/components/teaching/GradingCards";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import type { Grading } from "@/lib/academics/staff-overview";

// "Grading in use" under mark entry and review (task 0139): loaded for the chosen branch only. What was loaded is remembered with its branch, so one branch's grading is never shown under
// another while the next is on its way.
export function GradingInUse({ branchId, showBranch, version = 0 }: { branchId: string; showBranch: boolean; version?: number }) {
  const [loaded, setLoaded] = useState<{ branchId: string; items: Grading[] | null } | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    void getJson(`/api/v1/academics/result-sheets/grading?branchId=${encodeURIComponent(branchId)}`, stop.signal).then((r) => {
      if (stop.signal.aborted) return;
      setLoaded({ branchId, items: r.ok ? (r.data as unknown as { items: Grading[] }).items : null });
    });
    return () => stop.abort();
  }, [branchId, version]); // `version` moves when a scheme is changed on this screen

  if (loaded?.branchId !== branchId || loaded.items?.length === 0) return null;
  return (
    <CollapsibleSection id="results-grading" title="Grading in use" bodyClassName="mt-3" className="print:hidden">
      {loaded.items ? (
        <GradingCards items={loaded.items} showBranch={showBranch} />
      ) : (
        <p className="text-sm text-fg-muted">Couldn&apos;t load the grading in use. Reload the page to try again.</p>
      )}
    </CollapsibleSection>
  );
}
