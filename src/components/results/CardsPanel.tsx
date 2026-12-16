"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNotice } from "@/components/ui/Toaster";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { SwitchField } from "@/components/ui/SwitchField";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { getJson, sendJson } from "@/components/auth/postJson";
import { say, type BranchChoice } from "@/components/academics/common";
import { ReportCard, type Card } from "@/components/results/ReportCard";
import { TraitsDialog } from "@/components/results/TraitsDialog";
import { downloadBulkReportCardsPdf, downloadReportCardPdf } from "@/lib/academics/pdf-export";
import { REMARK_MAX_LENGTH, classText } from "@/lib/academics/report-card-rules";
import { classLabel } from "@/lib/academics/class-label";

// Report cards (Slice P2d, over P2c): pick a term, a class arm and a student, read the card, print it. Administrators may preview with unpublished results and write
// the two remarks (open until a result of the pupil's term is locked, task 0176; the server decides). Everything outside the card itself is hidden when printing.

type Term = { id: string; label: string; session: string; isCurrent: boolean };
type Group = { id: string; name: string; arms: { id: string; name: string; isDefault?: boolean }[] };
/// `cleared` (fees, task 0191) is only there for an administrator: the roster leaves it out for a class teacher.
type Student = { id: string; name: string; admissionNo: string; cleared?: boolean };

/// Who is cleared for fees this term, for an administrator. It identifies only: a report card is made whatever it says.
function ClearedBadge({ cleared }: { cleared: boolean }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cleared ? "border-ok-line bg-ok-bg text-ok-fg" : "border-line bg-surface text-fg-muted"}`}
    >
      {cleared ? "Fees cleared" : "Fees not cleared"}
    </span>
  );
}

export function CardsPanel({
  branches,
  selectedBranchId,
  onSelectBranch,
  initialArmId,
  initialStudentId,
}: {
  branches: BranchChoice[];
  selectedBranchId?: string;
  onSelectBranch?: (id: string) => void;
  initialArmId?: string;
  /// From a pupil's file (task 0141): chosen when the class's list has them.
  initialStudentId?: string;
}) {
  const [internalBranchId, setInternalBranchId] = useState(branches[0].id);
  const branchId = selectedBranchId ?? internalBranchId;
  const setBranchId = (id: string) => {
    setInternalBranchId(id);
    onSelectBranch?.(id);
  };
  const branch = branches.find((b) => b.id === branchId) ?? branches[0];
  const [terms, setTerms] = useState<Term[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [periodId, setPeriodId] = useState("");
  const [armId, setArmId] = useState("");
  // The arms whose pupils this person may read (task 0139); null = every arm.
  const [viewable, setViewable] = useState<string[] | null>(null);
  // The arms whose pupils' teacher's remark this person may write as class teacher.
  const [remarkArms, setRemarkArms] = useState<string[]>([]);
  // The arms whose report cards this person may bulk-download in one PDF as class teacher.
  const [bulkCardArms, setBulkCardArms] = useState<string[]>([]);
  const [students, setStudents] = useState<Student[] | null>(null);
  const [studentId, setStudentId] = useState("");
  const [preview, setPreview] = useState(false);
  const [card, setCard] = useState<Card | null>(null);
  // Trait ratings and attendance of the pupil on screen (task 0116).
  const [traitsOpen, setTraitsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCards, setBulkCards] = useState<Card[] | null>(null);
  const [bulkFilename, setBulkFilename] = useState("");
  const bulkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [downloading, setDownloading] = useState(false);
  const pdfRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useNotice();

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the terms and classes on a branch change is exactly what this effect is for
    setCard(null);
    setStudents(null);
    setArmId("");
    setStudentId("");
    setRemarkArms([]);
    setBulkCardArms([]);
    const q = encodeURIComponent(branchId);
    void Promise.all([
      getJson(`/api/v1/academics/result-sheets/options?branchId=${q}`),
      getJson(`/api/v1/academics/class-groups?branchId=${q}`),
    ]).then(([o, g]) => {
      if (!live) return;
      const bad = [o, g].find((r) => !r.ok);
      if (bad)
        return setError(
          bad.status === 403 ? "You don't have access to report cards in this branch." : say(bad, "Couldn't load this branch."),
        );
      setError(null);
      const { periods, viewableArmIds, remarkArmIds, bulkCardArmIds } = o.data as unknown as {
        periods: Term[];
        viewableArmIds?: string[] | null;
        remarkArmIds?: string[];
        bulkCardArmIds?: string[];
      };
      setTerms(periods);
      setPeriodId((periods.find((p) => p.isCurrent) ?? periods[0])?.id ?? "");
      const classGroups = (g.data as unknown as { classGroups: Group[] }).classGroups;
      setGroups(classGroups);
      setViewable(viewableArmIds ?? null);
      setRemarkArms(remarkArmIds ?? []);
      setBulkCardArms(bulkCardArmIds ?? []);
      // The class a link asked for, when it is one this person may read here.
      if (
        initialArmId &&
        classGroups.some((group) => group.arms.some((a) => a.id === initialArmId)) &&
        (!viewableArmIds || viewableArmIds.includes(initialArmId))
      )
        setArmId(initialArmId);
    });
    return () => {
      live = false;
    };
  }, [branchId, initialArmId]);

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the roster when the class or term changes is exactly what this effect is for
    setCard(null);
    setStudentId("");
    if (!armId || !periodId) return setStudents(null);
    void getJson(`/api/v1/academics/arms/${armId}/roster?periodId=${periodId}`).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(say(r, "Couldn't load the students."));
      setError(null);
      const roster = (r.data as unknown as { students: Student[] }).students;
      setStudents(roster);
      if (roster.some((s) => s.id === initialStudentId)) setStudentId(initialStudentId!);
    });
    return () => {
      live = false;
    };
  }, [armId, periodId, initialStudentId]);

  const loadCard = useCallback(async () => {
    if (!studentId || !periodId) return setCard(null);
    const r = await getJson(`/api/v1/students/${studentId}/report-card?periodId=${periodId}${preview ? "&preview=true" : ""}`);
    if (!r.ok) {
      setCard(null);
      return setError(say(r, "Couldn't load this report card."));
    }
    setError(null);
    setCard((r.data as unknown as { card: Card }).card);
  }, [studentId, periodId, preview]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the card when the choice changes is exactly what this effect is for
    void loadCard();
  }, [loadCard]);

  const armOptions = groups.flatMap((g) =>
    g.arms.filter((a) => !viewable || viewable.includes(a.id)).map((a) => ({ value: a.id, label: classLabel(g.name, a) })),
  );
  const locked = card?.subjects.some((s) => s.status === "LOCKED") ?? false;
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  const cardDocumentStem = (c: Card) => {
    const classPart = c.class ? classText(c.class, c.layout?.options?.classArm === true) : "Class";
    return `ReportCard_${c.student.name}_${classPart}_${c.period.label}_${c.period.session}`;
  };

  const printCurrentCard = () => {
    if (!card || typeof document === "undefined") return;
    const prev = document.title;
    document.title = cardDocumentStem(card).replace(/[^a-zA-Z0-9._-]+/g, "_");
    const restore = () => {
      document.title = prev;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
    setTimeout(restore, 1500);
  };

  useEffect(() => {
    if (!downloading || !card) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const target = pdfRef.current;
      if (!target) {
        if (!cancelled) setDownloading(false);
        return;
      }
      const filename = `${cardDocumentStem(card)}.pdf`;
      void downloadReportCardPdf(target, filename)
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
  }, [downloading, card, setNotice]);

  useEffect(() => {
    if (!bulkCards || bulkCards.length === 0) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const elements = bulkRefs.current.filter((el): el is HTMLDivElement => el !== null);
      if (elements.length === 0) {
        if (!cancelled) setBulkCards(null);
        return;
      }
      void downloadBulkReportCardsPdf(elements, bulkFilename)
        .then(() => {
          if (!cancelled)
            setNotice({ variant: "success", text: `Downloaded ${elements.length} report ${elements.length === 1 ? "card" : "cards"}.` });
        })
        .catch(() => {
          if (!cancelled) setNotice({ variant: "error", text: "Couldn't generate the combined PDF." });
        })
        .finally(() => {
          if (!cancelled) setBulkCards(null);
        });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [bulkCards, bulkFilename, setNotice]);

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        {branches.length > 1 && (
          <SelectField
            label="Branch"
            value={branchId}
            onChange={(e) => {
              setNotice(null);
              setBranchId(e.target.value);
            }}
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
          />
        )}
        <div aria-live="polite" className="empty:hidden">
          {notice && <Alert variant={notice.variant}>{notice.text}</Alert>}
          {error && <Alert variant="error">{error}</Alert>}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="Term"
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            options={terms.map((p) => ({ value: p.id, label: `${p.label} · ${p.session}` }))}
          />
          <SelectField
            label="Class"
            value={armId}
            onChange={(e) => setArmId(e.target.value)}
            options={[{ value: "", label: "Choose…" }, ...armOptions]}
          />
          <SelectField
            label="Student"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            disabled={!students}
            options={[
              { value: "", label: students ? (students.length ? "Choose…" : "No students in this class") : "Choose a class first" },
              ...(students ?? []).map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </div>
        {students && students.some((s) => s.cleared !== undefined) && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg-muted" role="status">
            <span>
              {students.filter((s) => s.cleared).length} of {students.length} cleared for fees this term.
            </span>
            {students.find((s) => s.id === studentId)?.cleared !== undefined && (
              <ClearedBadge cleared={students.find((s) => s.id === studentId)!.cleared === true} />
            )}
          </p>
        )}
        {viewable && groups.length > 0 && armOptions.length === 0 && (
          <p className="text-sm text-fg-muted">
            You are not a class teacher or subject teacher of any class in this branch, so there are no report cards for you to open here.
          </p>
        )}
        {branch.canEdit && (
          <SwitchField
            label="Preview with results that are not published yet"
            checked={preview}
            onChange={(e) => setPreview(e.target.checked)}
          />
        )}
        {armId && periodId && students && students.length > 0 && (branch.canEdit || bulkCardArms.includes(armId)) && (
          <div className="flex justify-end">
            <Button variant="secondary" loading={bulkCards !== null} onClick={() => setBulkOpen(true)}>
              Download class PDF
            </Button>
          </div>
        )}
      </div>

      {card && (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
            <Button variant="secondary" onClick={() => setTraitsOpen(true)}>
              Traits and attendance
            </Button>
            <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
              History
            </Button>
            <Button variant="secondary" onClick={printCurrentCard}>
              Print this report card
            </Button>
            <Button variant="secondary" loading={downloading} onClick={() => setDownloading(true)}>
              Download report card
            </Button>
          </div>
          <ReportCard card={card} origin={origin} />
          {downloading && (
            <div data-theme="light" aria-hidden="true" className="pointer-events-none fixed top-0 left-[-99999px] z-[-1]">
              <div ref={pdfRef} className="w-198.5 bg-white p-6 text-[#0f172a]">
                <ReportCard card={card} origin={origin} />
              </div>
            </div>
          )}
          {historyOpen && (
            <ReportHistoryDialog
              studentId={card.student.id}
              studentName={card.student.name}
              periodId={card.period.id}
              onClose={() => setHistoryOpen(false)}
            />
          )}
          {traitsOpen && (
            <TraitsDialog
              studentId={card.student.id}
              periodId={card.period.id}
              onClose={() => setTraitsOpen(false)}
              onSaved={async (text) => {
                setTraitsOpen(false);
                setNotice({ variant: "success", text });
                await loadCard();
              }}
            />
          )}
          {(branch.canEdit || remarkArms.includes(armId)) && (
            <RemarksForm
              key={`${card.student.id}|${card.period.id}`}
              studentId={card.student.id}
              periodId={card.period.id}
              initial={card.remarks}
              frozen={locked}
              canWritePrincipal={branch.canEdit}
              onSaved={async (text) => {
                setNotice({ variant: "success", text });
                await loadCard();
              }}
            />
          )}
        </>
      )}
      {bulkOpen && armId && periodId && students && (
        <BulkCardsDialog
          armId={armId}
          armLabel={armOptions.find((a) => a.value === armId)?.label ?? "Class"}
          periodId={periodId}
          term={terms.find((t) => t.id === periodId)}
          preview={preview}
          students={students}
          onClose={() => setBulkOpen(false)}
          onDownload={(cards, filename) => {
            bulkRefs.current = [];
            setBulkOpen(false);
            setBulkFilename(filename);
            setBulkCards(cards);
          }}
        />
      )}
      {bulkCards && bulkCards.length > 0 && (
        <div data-theme="light" aria-hidden="true" className="pointer-events-none fixed top-0 left-[-99999px] z-[-1]">
          {bulkCards.map((c, idx) => (
            <div
              key={c.student.id}
              ref={(el) => {
                bulkRefs.current[idx] = el;
              }}
              className="w-198.5 bg-white p-6 text-[#0f172a]"
            >
              <ReportCard card={c} origin={origin} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RemarksForm({
  studentId,
  periodId,
  initial,
  frozen,
  canWritePrincipal,
  onSaved,
}: {
  studentId: string;
  periodId: string;
  initial: { teacher: string | null; principal: string | null };
  frozen: boolean;
  canWritePrincipal: boolean;
  onSaved: (text: string) => Promise<void>;
}) {
  const [teacher, setTeacher] = useState(initial.teacher ?? "");
  const [principal, setPrincipal] = useState(initial.principal ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || frozen) return;
    setPending(true);
    setProblem(null);
    const reply = await sendJson(`/api/v1/students/${studentId}/report-remarks`, "PUT", {
      periodId,
      teacherRemark: teacher.trim() || null,
      ...(canWritePrincipal ? { principalRemark: principal.trim() || null } : {}),
    });
    setPending(false);
    if (reply.ok) await onSaved("Remarks saved.");
    else setProblem(say(reply, "That didn't work."));
  }
  const area =
    "min-h-24 w-full rounded-xl border border-line bg-field p-3 text-sm text-fg disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none";
  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-3 rounded-2xl border border-line bg-surface p-4 print:hidden"
      aria-label="Remarks"
    >
      <h3 className="text-sm font-semibold text-fg">Remarks</h3>
      {frozen && (
        <p className="text-sm text-fg-muted">
          This student&apos;s results are locked, so the remarks can no longer change. An administrator can unlock them in Review.
        </p>
      )}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="teacher-remark" className="block text-xs font-semibold tracking-wide text-fg-2 uppercase">
            Teacher&apos;s remark
          </label>
          <span className="text-xs text-fg-muted tabular-nums">
            {teacher.length}/{REMARK_MAX_LENGTH}
          </span>
        </div>
        <textarea
          id="teacher-remark"
          className={area}
          value={teacher}
          maxLength={REMARK_MAX_LENGTH}
          disabled={frozen || pending}
          onChange={(e) => setTeacher(e.target.value)}
        />
      </div>
      {canWritePrincipal && (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="principal-remark" className="block text-xs font-semibold tracking-wide text-fg-2 uppercase">
              Principal&apos;s remark
            </label>
            <span className="text-xs text-fg-muted tabular-nums">
              {principal.length}/{REMARK_MAX_LENGTH}
            </span>
          </div>
          <textarea
            id="principal-remark"
            className={area}
            value={principal}
            maxLength={REMARK_MAX_LENGTH}
            disabled={frozen || pending}
            onChange={(e) => setPrincipal(e.target.value)}
          />
        </div>
      )}
      {problem && <Alert variant="error">{problem}</Alert>}
      <div className="flex justify-end">
        <Button type="submit" disabled={frozen} loading={pending}>
          Save remarks
        </Button>
      </div>
    </form>
  );
}

function ReportHistoryDialog({
  studentId,
  studentName,
  periodId,
  onClose,
}: {
  studentId: string;
  studentName: string;
  periodId: string;
  onClose: () => void;
}) {
  const [items, setItems] = useState<{ id: string; at: string; actorName: string; summary: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void getJson(`/api/v1/students/${encodeURIComponent(studentId)}/report-history?periodId=${encodeURIComponent(periodId)}`).then((r) => {
      if (!live) return;
      if (!r.ok) {
        setError(say(r, "Couldn't load history."));
        return;
      }
      setItems((r.data as { history: { id: string; at: string; actorName: string; summary: string }[] }).history);
    });
    return () => {
      live = false;
    };
  }, [studentId, periodId]);

  return (
    <Dialog open onClose={onClose} title={`Edit history — ${studentName}`}>
      {error && <Alert variant="error">{error}</Alert>}
      {!items && !error && (
        <p className="text-sm text-fg-muted" aria-busy="true">
          Loading history…
        </p>
      )}
      {items && items.length === 0 && <p className="text-sm text-fg-muted">No edits recorded for remarks, traits, or attendance yet.</p>}
      {items && items.length > 0 && (
        <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <p className="font-semibold text-fg">{item.summary}</p>
              <p className="mt-0.5 text-xs text-fg-muted">
                By <strong className="text-fg">{item.actorName}</strong> · {new Date(item.at).toLocaleString()}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function BulkCardsDialog({
  armId,
  armLabel,
  periodId,
  term,
  preview,
  students,
  onClose,
  onDownload,
}: {
  armId: string;
  armLabel: string;
  periodId: string;
  term?: Term;
  preview: boolean;
  students: Student[];
  onClose: () => void;
  onDownload: (cards: Card[], filename: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>(() => students.map((s) => s.id));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = students.filter((s) => {
    const q = search.trim().toLowerCase();
    return !q || s.name.toLowerCase().includes(q) || s.admissionNo.toLowerCase().includes(q);
  });

  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  async function download(all: boolean) {
    if (pending) return;
    const ids = all ? students.map((s) => s.id) : selected;
    if (ids.length === 0) return;
    setPending(true);
    setError(null);
    const params = new URLSearchParams({
      periodId,
      ...(preview ? { preview: "true" } : {}),
      ...(all ? {} : { studentIds: ids.join(",") }),
    });
    const r = await getJson(`/api/v1/academics/arms/${encodeURIComponent(armId)}/report-cards?${params.toString()}`);
    setPending(false);
    if (!r.ok) {
      setError(say(r, "Couldn't load report cards."));
      return;
    }
    const cards = (r.data as { cards: Card[] }).cards;
    if (cards.length === 0) {
      setError("No report cards matched.");
      return;
    }
    const termPart = term ? `${term.label}_${term.session}` : "Term";
    const prefix = all ? "ClassReportCards" : "FilteredReportCards";
    onDownload(cards, `${prefix}_${armLabel}_${termPart}.pdf`);
  }

  return (
    <Dialog open onClose={onClose} title={`Download class PDF — ${armLabel}`}>
      <div className="space-y-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter pupils by name or admission number…"
          aria-label="Filter pupils"
          className="min-h-10 w-full rounded-xl border border-line bg-field px-3 py-2 text-sm text-fg focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none"
        />
        <div className="flex items-center justify-between text-xs text-fg-muted">
          <span>
            {selected.length} of {students.length} selected
          </span>
          <div className="flex gap-3">
            <button type="button" onClick={() => setSelected(students.map((s) => s.id))} className="font-semibold text-fg underline">
              Select all
            </button>
            {students.some((s) => s.cleared !== undefined) && (
              <button
                type="button"
                onClick={() => setSelected(students.filter((s) => s.cleared).map((s) => s.id))}
                className="font-semibold text-fg underline"
              >
                Select cleared
              </button>
            )}
            <button type="button" onClick={() => setSelected([])} className="font-semibold text-fg underline">
              Clear
            </button>
          </div>
        </div>
        <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {visible.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <input
                type="checkbox"
                id={`bulk-${s.id}`}
                checked={selected.includes(s.id)}
                onChange={() => toggle(s.id)}
                className="h-4 w-4 rounded border-line"
              />
              <label htmlFor={`bulk-${s.id}`} className="flex flex-1 flex-wrap items-center gap-x-2 gap-y-1 cursor-pointer text-fg">
                <span className="break-words">
                  {s.name} <span className="text-xs text-fg-muted">({s.admissionNo})</span>
                </span>
                {s.cleared !== undefined && <ClearedBadge cleared={s.cleared} />}
              </label>
            </li>
          ))}
        </ul>
        {error && <Alert variant="error">{error}</Alert>}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="secondary" loading={pending} disabled={selected.length === 0} onClick={() => void download(false)}>
            Download selected ({selected.length})
          </Button>
          <Button variant="primary" loading={pending} onClick={() => void download(true)}>
            Download all ({students.length})
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
