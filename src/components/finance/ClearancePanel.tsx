"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { TONE } from "@/components/ui/tone";
import { GENERIC_ERROR, getJson, sendJson } from "@/components/auth/postJson";

// Fee clearance (task 0191): which pupils are cleared for a term (school fees and any other fees). A person marks it; the invoice is only a hint ("Select fully paid" picks the pupils whose invoice is
// paid, so a whole class is one click, but nothing is marked until "Mark cleared"). It identifies only: no report card or access code is withheld because of it. For administrators of the branch.

type Invoice = "PAID" | "PART" | "UNPAID" | "NONE";
type Row = {
  studentId: string;
  name: string;
  admissionNo: string;
  className: string;
  cleared: boolean;
  note: string | null;
  invoice: Invoice;
};
type Listing = { term: string; rows: Row[]; total: number; cleared: number; truncated: boolean };

const INVOICE_TEXT: Record<Invoice, string> = { PAID: "Invoice paid", PART: "Part paid", UNPAID: "Not paid", NONE: "No invoice" };
const BATCH = 200;

function Chip({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={`max-w-full rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONE[tone].chip}`}>{children}</span>;
}

export function ClearancePanel({
  branchId,
  periods,
  classGroups,
}: {
  branchId: string;
  periods: { id: string; label: string; current?: boolean }[];
  classGroups: { id: string; name: string }[];
}) {
  const [periodId, setPeriodId] = useState(() => periods.find((p) => p.current)?.id ?? periods[0]?.id ?? "");
  const [classGroupId, setClassGroupId] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<Listing | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!periodId) return;
      const params = new URLSearchParams({
        branchId,
        periodId,
        ...(classGroupId ? { classGroupId } : {}),
        ...(q.trim().length > 0 ? { q: q.trim() } : {}),
      });
      const reply = await getJson(`/api/v1/finance/clearance?${params}`, signal);
      if (signal?.aborted) return;
      if (reply.ok) {
        setData(reply.data as unknown as Listing);
        setError(null);
      } else setError(reply.message ?? GENERIC_ERROR);
    },
    [branchId, periodId, classGroupId, q],
  );

  useEffect(() => {
    const controller = new AbortController();
    const wait = setTimeout(() => void load(controller.signal), q ? 300 : 0);
    return () => {
      clearTimeout(wait);
      controller.abort();
    };
  }, [load, q]);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const picked = rows.filter((r) => selected.has(r.studentId));
  const toMark = picked.filter((r) => !r.cleared);
  const toUnmark = picked.filter((r) => r.cleared);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  async function apply(list: Row[], cleared: boolean) {
    if (busy || list.length === 0) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    let changed = 0;
    for (let i = 0; i < list.length; i += BATCH) {
      const reply = await sendJson("/api/v1/finance/clearance", "PUT", {
        branchId,
        periodId,
        studentIds: list.slice(i, i + BATCH).map((r) => r.studentId),
        cleared,
      });
      if (!reply.ok) {
        setError(reply.message ?? GENERIC_ERROR);
        break;
      }
      changed += (reply.data as unknown as { changed: number }).changed;
    }
    setBusy(false);
    if (changed > 0)
      setNotice(`${changed} ${changed === 1 ? "pupil" : "pupils"} ${cleared ? "marked as cleared" : "no longer marked as cleared"}.`);
    setSelected(new Set());
    await load();
  }

  if (periods.length === 0) return <Alert variant="info">Set up a term under Academics first: clearance is for one term.</Alert>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        Mark the pupils who have cleared their school fees and other fees for a term. The mark shows when report cards are made and access
        slips are handed out. It does not hold anything back.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="Term"
          value={periodId}
          onChange={(e) => (setPeriodId(e.target.value), setSelected(new Set()))}
          options={periods.map((p) => ({ value: p.id, label: p.current ? `${p.label} (current)` : p.label }))}
        />
        <SelectField
          label="Class"
          value={classGroupId}
          onChange={(e) => (setClassGroupId(e.target.value), setSelected(new Set()))}
          options={[{ value: "", label: "Every class" }, ...classGroups.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <TextField label="Find a pupil" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or admission number" />
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {notice && (
        <p className="text-sm text-ok-fg" role="status">
          {notice}
        </p>
      )}
      {data === null && !error && <p className="text-sm text-fg-muted">Loading…</p>}
      {data && (
        <>
          <p className="text-sm text-fg" role="status">
            <strong>{data.cleared}</strong> of {data.total} {data.total === 1 ? "pupil" : "pupils"} cleared for {data.term}
            {data.truncated ? `. Showing the first ${rows.length}: choose a class to narrow it.` : "."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSelected(new Set(rows.map((r) => r.studentId)))}
              disabled={rows.length === 0}
            >
              Select all shown
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSelected(new Set(rows.filter((r) => r.invoice === "PAID" && !r.cleared).map((r) => r.studentId)))}
              disabled={!rows.some((r) => r.invoice === "PAID" && !r.cleared)}
            >
              Select fully paid
            </Button>
            <Button type="button" variant="secondary" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
              Clear selection
            </Button>
            <Button type="button" onClick={() => void apply(toMark, true)} disabled={busy || toMark.length === 0}>
              Mark cleared ({toMark.length})
            </Button>
            <Button type="button" variant="secondary" onClick={() => void apply(toUnmark, false)} disabled={busy || toUnmark.length === 0}>
              Remove mark ({toUnmark.length})
            </Button>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-fg-muted">No pupils match.</p>
          ) : (
            <ul aria-label="Pupils" className="divide-y divide-line rounded-xl border border-line">
              {rows.map((r) => (
                <li key={r.studentId} className="p-3">
                  <CheckboxField
                    label={
                      <span className="block min-w-0">
                        <span className="block break-words font-semibold text-fg">{r.name}</span>
                        <span className="block text-xs text-fg-muted">{[r.admissionNo, r.className].filter(Boolean).join(" · ")}</span>
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          {r.cleared ? <Chip tone="ok">Cleared</Chip> : <Chip tone="neutral">Not cleared</Chip>}
                          <Chip tone={r.invoice === "PAID" ? "ok" : r.invoice === "NONE" ? "neutral" : "warn"}>
                            {INVOICE_TEXT[r.invoice]}
                          </Chip>
                        </span>
                      </span>
                    }
                    checked={selected.has(r.studentId)}
                    onChange={() => toggle(r.studentId)}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
