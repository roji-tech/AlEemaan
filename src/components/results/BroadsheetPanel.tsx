"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNotice } from "@/components/ui/Toaster";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/SelectField";
import { SwitchField } from "@/components/ui/SwitchField";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { getJson } from "@/components/auth/postJson";
import { say, type BranchChoice } from "@/components/academics/common";
import { BroadsheetPdfPages, BroadsheetSheet, broadsheetPdfPageCount } from "@/components/results/BroadsheetSheet";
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
  /// One class, or several separated by commas (the full page's link carries all the chosen classes).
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
  // The classes chosen (task 0173: several at once, on the screen, in print and in one PDF), kept in the order of the class list.
  const [armIds, setArmIds] = useState<string[]>([]);
  const [includeUnpublished, setIncludeUnpublished] = useState(false);
  const [sheets, setSheets] = useState<BroadsheetData[]>([]);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const loadRun = useRef(0);
  const [downloading, setDownloading] = useState(false);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, setNotice] = useNotice();

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading broadsheet options on branch change
    setOptions(null);
    setSheets([]);
    setSessionId("");
    setPeriodId("");
    setArmIds([]);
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

      const wanted = (initialArmId ?? "").split(",").filter((id) => data.arms.some((a) => a.id === id));
      if (wanted.length > 0) {
        setArmIds(data.arms.filter((a) => wanted.includes(a.id)).map((a) => a.id));
      } else if (data.arms.length === 1) {
        setArmIds([data.arms[0].id]);
      }
    });
    return () => {
      live = false;
    };
  }, [branchId, initialSessionId, initialPeriodId, initialArmId]);

  const activeSession = options?.sessions.find((s) => s.id === sessionId) ?? null;

  const loadBroadsheets = useCallback(async () => {
    const run = ++loadRun.current;
    if (!sessionId || !periodId || armIds.length === 0) {
      setSheets([]);
      return;
    }
    setLoadingSheet(true);
    // One request per class (the server answers one class at a time), four at a time; the answers are kept in the order of the list.
    const found: (BroadsheetData | null)[] = armIds.map(() => null);
    const failures: string[] = [];
    let next = 0;
    const worker = async () => {
      while (next < armIds.length) {
        const index = next++;
        const params = new URLSearchParams({
          branchId,
          sessionId,
          periodId,
          classArmId: armIds[index],
          ...(includeUnpublished ? { includeUnpublished: "true" } : {}),
        });
        const r = await getJson(`/api/v1/academics/broadsheet?${params.toString()}`);
        if (r.ok) found[index] = (r.data as unknown as { broadsheet: BroadsheetData }).broadsheet;
        else failures.push(say(r, "Couldn't load this broadsheet."));
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, armIds.length) }, worker));
    if (run !== loadRun.current) return; // the choice changed while these were loading: the newer answer is the one to show
    setLoadingSheet(false);
    setSheets(found.filter((x): x is BroadsheetData => x !== null));
    setError(
      failures.length === 0
        ? null
        : failures.length === 1
          ? failures[0]
          : `${failures[0]} (${failures.length - 1} more class${failures.length === 2 ? "" : "es"} failed too.)`,
    );
  }, [branchId, sessionId, periodId, armIds, includeUnpublished]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading broadsheets when filters change
    void loadBroadsheets();
  }, [loadBroadsheets]);

  useEffect(() => {
    if (!downloading || sheets.length === 0) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const elements = pageRefs.current.filter((el): el is HTMLDivElement => el !== null);
      if (elements.length === 0) {
        if (!cancelled) setDownloading(false);
        return;
      }
      const first = sheets[0];
      const termPart = first.period ? first.period.label : "Combined";
      const classPart = sheets.length === 1 ? first.class.label : `${sheets.length}_classes`;
      const filename = `Broadsheet_${classPart}_${first.session.label}_${termPart}.pdf`;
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
  }, [downloading, sheets, setNotice]);

  const fullPageParams = new URLSearchParams({ branch: branchId });
  if (sessionId) fullPageParams.set("session", sessionId);
  if (periodId) fullPageParams.set("period", periodId);
  if (armIds.length > 0) fullPageParams.set("arm", armIds.join(","));

  const hasAnyScored = sheets.some((sheet) => sheet.rows.some((r) => r.total !== null));
  const unpublishedCount = sheets.reduce((n, sheet) => n + sheet.unpublishedCount, 0);
  // Where each class's pages start in the PDF's list of pages.
  const pageStarts = sheets.reduce<number[]>(
    (starts, sheet, i) => [...starts, i === 0 ? 0 : starts[i - 1] + broadsheetPdfPageCount(sheets[i - 1].rows)],
    [],
  );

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
          </div>
        ) : null}

        {options && !options.disabledBySetting && options.arms.length > 0 && options.sessions.length > 0 && (
          <fieldset className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <legend className="text-sm font-semibold text-fg">Classes</legend>
              <div className="flex gap-2">
                <Button variant="secondary" className="min-h-9 px-3 py-1.5" onClick={() => setArmIds(options.arms.map((a) => a.id))}>
                  Select all
                </Button>
                <Button variant="secondary" className="min-h-9 px-3 py-1.5" disabled={armIds.length === 0} onClick={() => setArmIds([])}>
                  Clear
                </Button>
              </div>
            </div>
            <div className="grid gap-x-4 rounded-2xl border border-line bg-surface px-3 py-1 sm:grid-cols-2 lg:grid-cols-3">
              {options.arms.map((a) => (
                <CheckboxField
                  key={a.id}
                  label={a.label}
                  checked={armIds.includes(a.id)}
                  onChange={(e) =>
                    setArmIds((current) =>
                      options.arms.filter((x) => (x.id === a.id ? e.target.checked : current.includes(x.id))).map((x) => x.id),
                    )
                  }
                />
              ))}
            </div>
          </fieldset>
        )}

        {options?.canIncludeUnpublished && (
          <SwitchField
            label="Preview with results that are not published yet"
            checked={includeUnpublished}
            onChange={(e) => setIncludeUnpublished(e.target.checked)}
          />
        )}
      </div>

      {loadingSheet && sheets.length === 0 && (
        <p className="text-sm text-fg-muted print:hidden" aria-busy="true">
          Loading {armIds.length === 1 ? "broadsheet" : "broadsheets"}…
        </p>
      )}

      {sheets.length > 0 && (
        <>
          {!hasAnyScored && unpublishedCount > 0 && !includeUnpublished && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4 text-sm text-fg-2 print:hidden">
              <p>
                {options?.canIncludeUnpublished
                  ? `There are ${unpublishedCount} unpublished results in ${sheets.length === 1 ? "this class" : "these classes"}, which are hidden until published.`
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
              Print broadsheet{sheets.length > 1 ? "s" : ""}
            </Button>
            <Button
              variant="primary"
              loading={downloading}
              onClick={() => {
                pageRefs.current = [];
                setDownloading(true);
              }}
            >
              Download PDF{sheets.length > 1 ? ` (${sheets.length} classes)` : ""}
            </Button>
          </div>

          {/* One sheet under another; in print each class starts on a new page. */}
          <div className="space-y-6 print:space-y-0">
            {sheets.map((sheet) => (
              <BroadsheetSheet key={sheet.class.label + sheet.branch.id + (sheet.period?.id ?? "all")} data={sheet} />
            ))}
          </div>
          {downloading &&
            sheets.map((sheet, i) => (
              <BroadsheetPdfPages
                key={sheet.class.label + i}
                data={sheet}
                setPageRef={(idx, el) => {
                  pageRefs.current[pageStarts[i] + idx] = el;
                }}
              />
            ))}
        </>
      )}
    </div>
  );
}
