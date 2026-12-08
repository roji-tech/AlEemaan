"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNotice } from "@/components/ui/Toaster";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/SelectField";
import { SwitchField } from "@/components/ui/SwitchField";
import { getJson } from "@/components/auth/postJson";
import { say, type BranchChoice } from "@/components/academics/common";
import { BroadsheetPdfPages, BroadsheetSheet } from "@/components/results/BroadsheetSheet";
import { ALL_TERMS_PERIOD, type BroadsheetData } from "@/lib/academics/broadsheet-rules";
import { downloadBroadsheetPdf } from "@/lib/academics/pdf-export";

type SessionOption = {
  id: string;
  label: string;
  status: string;
  periods: { id: string; label: string; isCurrent: boolean }[];
};

type BroadsheetOptions = {
  sessions: SessionOption[];
  arms: { id: string; label: string; classGroupId: string }[];
  canIncludeUnpublished: boolean;
  disabledBySetting: boolean;
};

export function BroadsheetPanel({
  branches,
  selectedBranchId,
  onSelectBranch,
  initialSessionId,
  initialPeriodId,
  initialArmId,
  showOpenPageLink = false,
}: {
  branches: BranchChoice[];
  selectedBranchId?: string;
  onSelectBranch?: (id: string) => void;
  initialSessionId?: string;
  initialPeriodId?: string;
  initialArmId?: string;
  showOpenPageLink?: boolean;
}) {
  const [internalBranchId, setInternalBranchId] = useState(branches[0].id);
  const branchId = selectedBranchId ?? internalBranchId;
  const setBranchId = (id: string) => {
    setInternalBranchId(id);
    onSelectBranch?.(id);
  };

  const [options, setOptions] = useState<BroadsheetOptions | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [armId, setArmId] = useState("");
  const [includeUnpublished, setIncludeUnpublished] = useState(false);
  const [broadsheet, setBroadsheet] = useState<BroadsheetData | null>(null);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, setNotice] = useNotice();

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading broadsheet options on branch change
    setOptions(null);
    setBroadsheet(null);
    setSessionId("");
    setPeriodId("");
    setArmId("");
    setIncludeUnpublished(false);
    void getJson(`/api/v1/academics/broadsheet/options?branchId=${encodeURIComponent(branchId)}`).then((r) => {
      if (!live) return;
      if (!r.ok) {
        setError(r.status === 403 ? "You don't have access to broadsheets in this branch." : say(r, "Couldn't load broadsheet options."));
        return;
      }
      setError(null);
      const data = r.data as unknown as BroadsheetOptions;
      setOptions(data);

      const chosenSession =
        data.sessions.find((s) => s.id === initialSessionId) ?? data.sessions.find((s) => s.status === "ACTIVE") ?? data.sessions[0];
      const nextSessionId = chosenSession?.id ?? "";
      setSessionId(nextSessionId);

      if (chosenSession) {
        const hasInitialPeriod = initialPeriodId === ALL_TERMS_PERIOD || chosenSession.periods.some((p) => p.id === initialPeriodId);
        const defaultPeriod = chosenSession.periods.find((p) => p.isCurrent) ?? chosenSession.periods[0];
        setPeriodId(hasInitialPeriod && initialPeriodId ? initialPeriodId : (defaultPeriod?.id ?? ALL_TERMS_PERIOD));
      }

      if (initialArmId && data.arms.some((a) => a.id === initialArmId)) {
        setArmId(initialArmId);
      } else if (data.arms.length === 1) {
        setArmId(data.arms[0].id);
      }
    });
    return () => {
      live = false;
    };
  }, [branchId, initialSessionId, initialPeriodId, initialArmId]);

  const activeSession = options?.sessions.find((s) => s.id === sessionId) ?? null;

  const loadBroadsheet = useCallback(async () => {
    if (!sessionId || !periodId || !armId) {
      setBroadsheet(null);
      return;
    }
    setLoadingSheet(true);
    const params = new URLSearchParams({
      branchId,
      sessionId,
      periodId,
      classArmId: armId,
      ...(includeUnpublished ? { includeUnpublished: "true" } : {}),
    });
    const r = await getJson(`/api/v1/academics/broadsheet?${params.toString()}`);
    setLoadingSheet(false);
    if (!r.ok) {
      setBroadsheet(null);
      setError(say(r, "Couldn't load this broadsheet."));
      return;
    }
    setError(null);
    setBroadsheet((r.data as unknown as { broadsheet: BroadsheetData }).broadsheet);
  }, [branchId, sessionId, periodId, armId, includeUnpublished]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading broadsheet when filters change
    void loadBroadsheet();
  }, [loadBroadsheet]);

  useEffect(() => {
    if (!downloading || !broadsheet) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const elements = pageRefs.current.filter((el): el is HTMLDivElement => el !== null);
      if (elements.length === 0) {
        if (!cancelled) setDownloading(false);
        return;
      }
      const termPart = broadsheet.period ? broadsheet.period.label : "Combined";
      const filename = `Broadsheet_${broadsheet.class.label}_${broadsheet.session.label}_${termPart}.pdf`;
      void downloadBroadsheetPdf(elements, filename)
        .catch(() => {
          if (!cancelled) setNotice({ variant: "error", text: "Couldn't generate the PDF." });
        })
        .finally(() => {
          if (!cancelled) setDownloading(false);
        });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [downloading, broadsheet, setNotice]);

  const fullPageParams = new URLSearchParams({ branch: branchId });
  if (sessionId) fullPageParams.set("session", sessionId);
  if (periodId) fullPageParams.set("period", periodId);
  if (armId) fullPageParams.set("arm", armId);

  const hasAnyScored = broadsheet?.rows.some((r) => r.total !== null) ?? false;

  return (
    <div className="space-y-6">
      <div className="space-y-4 print:hidden">
        <div className="flex flex-wrap items-end justify-between gap-3">
          {branches.length > 1 && (
            <div className="min-w-56 flex-1">
              <SelectField
                label="Branch"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                options={branches.map((b) => ({ value: b.id, label: b.name }))}
              />
            </div>
          )}
          {showOpenPageLink && (
            <Link
              href={`/results/broadsheet?${fullPageParams.toString()}`}
              className="inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-surface px-4 py-2 text-sm font-semibold text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Open full page
            </Link>
          )}
        </div>

        <div aria-live="polite" className="empty:hidden">
          {error && <Alert variant="error">{error}</Alert>}
        </div>

        {options && options.disabledBySetting ? (
          <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
            Your administrator has turned off class broadsheets for class teachers in this branch.
          </p>
        ) : options && options.arms.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
            {options.canIncludeUnpublished
              ? "There are no active classes in this branch yet."
              : "You are not a class teacher of any class in this branch, so there are no broadsheets for you to open here."}
          </p>
        ) : options && options.sessions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
            There is no active or closed academic session in this branch yet.
          </p>
        ) : options ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              label="Session"
              value={sessionId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSessionId(nextId);
                const nextSession = options.sessions.find((s) => s.id === nextId);
                const def = nextSession?.periods.find((p) => p.isCurrent) ?? nextSession?.periods[0];
                setPeriodId(def?.id ?? ALL_TERMS_PERIOD);
              }}
              options={options.sessions.map((s) => ({ value: s.id, label: s.label }))}
            />
            <SelectField
              label="Term"
              value={periodId}
              onChange={(e) => setPeriodId(e.target.value)}
              disabled={!activeSession || activeSession.periods.length === 0}
              options={[
                ...(activeSession?.periods.map((p) => ({ value: p.id, label: p.label })) ?? []),
                { value: ALL_TERMS_PERIOD, label: "All terms (Combined)" },
              ]}
            />
            <SelectField
              label="Class"
              value={armId}
              onChange={(e) => setArmId(e.target.value)}
              options={[{ value: "", label: "Choose…" }, ...options.arms.map((a) => ({ value: a.id, label: a.label }))]}
            />
          </div>
        ) : null}

        {options?.canIncludeUnpublished && (
          <SwitchField
            label="Preview with results that are not published yet"
            checked={includeUnpublished}
            onChange={(e) => setIncludeUnpublished(e.target.checked)}
          />
        )}
      </div>

      {loadingSheet && !broadsheet && (
        <p className="text-sm text-fg-muted print:hidden" aria-busy="true">
          Loading broadsheet…
        </p>
      )}

      {broadsheet && (
        <>
          {!hasAnyScored && broadsheet.unpublishedCount > 0 && !includeUnpublished && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4 text-sm text-fg-2 print:hidden">
              <p>
                {options?.canIncludeUnpublished
                  ? `There are ${broadsheet.unpublishedCount} unpublished results in this class, which are hidden until published.`
                  : "No published results for this term yet. Combined results appear here once an administrator publishes them."}
              </p>
              {options?.canIncludeUnpublished && (
                <Button variant="secondary" onClick={() => setIncludeUnpublished(true)}>
                  Preview unpublished results
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
            <Button variant="secondary" onClick={() => window.print()}>
              Print broadsheet
            </Button>
            <Button
              variant="primary"
              loading={downloading}
              onClick={() => {
                pageRefs.current = [];
                setDownloading(true);
              }}
            >
              Download PDF
            </Button>
          </div>

          <BroadsheetSheet data={broadsheet} />
          {downloading && (
            <BroadsheetPdfPages
              data={broadsheet}
              setPageRef={(idx, el) => {
                pageRefs.current[idx] = el;
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
