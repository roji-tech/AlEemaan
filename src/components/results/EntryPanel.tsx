"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNotice } from "@/components/ui/Toaster";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { getJson, sendJson } from "@/components/auth/postJson";
import { say, type BranchChoice } from "@/components/academics/common";
import { TeacherSchemePanel } from "@/components/results/TeacherSchemePanel";
import { OptionalChooser } from "@/components/teaching/OptionalChooser";
import { classLabel } from "@/lib/academics/class-label";
import { MARK_FILTERS, markGroup, showsPupil, type MarkFilter } from "@/lib/academics/mark-filter";

// Enter marks (Slice P2d, over the P2a/P2b APIs): the grid for one subject in one arm and term. The total and letter beside each row are computed here from the
// scheme and scale FOR DISPLAY while the teacher types; the server recomputes everything on save and is the truth. Rows past DRAFT are read-only with their status.

type Option = {
  periods: { id: string; label: string; session: string; isCurrent: boolean }[];
  pairs: { classArmId: string; armName: string; subjectId: string; subjectName: string }[];
  /// The arms this person is class teacher of, and whether that lets them enter marks (task 0139): to say why there is nothing to enter.
  classTeacherOf?: string[];
  classTeacherEnterMarks?: boolean;
  /// The arms whose optional subjects this class teacher may choose pupils for (task 0148).
  chooserArmIds?: string[];
};

/// Why a teacher has nothing to enter, in their terms.
function nothingFor(options: Option): string {
  const own = options.classTeacherOf ?? [];
  if (own.length === 0)
    return "You are not assigned to any subject in this branch yet. Ask an administrator to assign you on the Academics page.";
  const classes = own.join(", ");
  return options.classTeacherEnterMarks
    ? `You are the class teacher of ${classes}, but it studies no subjects yet. They are set on the class page (Overview, My classes).`
    : `You are the class teacher of ${classes}. Marks are entered by each subject's teacher; an administrator can let class teachers enter them, or assign you the subjects you teach.`;
}
type Band = { min: number; max: number; letter: string; remark: string };
type Sheet = {
  /// An optional subject (task 0148): how many of the arm's pupils are not listed because they do not take it.
  optional: { notTaking: number; armSize: number } | null;
  period: { id: string; label: string; session: string };
  classArm: { id: string; name: string; classGroupName: string };
  subject: { id: string; name: string };
  scheme: {
    id: string;
    name: string;
    totalMax: number;
    examMax: number;
    components: { name: string; max: number }[];
    /// The teacher's own scheme for this subject (task 0139); `pending`: waiting for approval.
    own?: boolean;
    pending?: boolean;
    heldBack?: string | null;
  };
  scale: { id: string; bands: Band[] };
  students: {
    id: string;
    name: string;
    admissionNo: string;
    result: {
      id: string;
      status: string;
      parts: { name: string; score: number }[];
      exam: number;
      total: number;
      gradeLetter: string;
      gradeRemark: string;
      /// A draft this person may submit; `enteredBy` names the person when it is someone else's.
      submittable: boolean;
      enteredBy: string | null;
    } | null;
  }[];
};
type Cells = { parts: string[]; exam: string };

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  PUBLISHED: "Published",
  LOCKED: "Locked",
};
const fmt = (n: number) => String(Math.round(n * 100) / 100);

// Under 640 px the marks table is a card for each pupil (task 0197): it was 640 px wide and had to be swiped, with the exam box off the screen. The same table and the same boxes,
// laid out again by CSS; the roles are stated because a table drawn this way can lose them, and a cell shows its column's name above it (`data-label`).
const CARD_ROW = "max-sm:grid max-sm:grid-cols-3 max-sm:gap-x-2 max-sm:gap-y-2 max-sm:p-3 max-sm:first:border-t-0";
const CARD_LABEL =
  "max-sm:before:mb-1 max-sm:before:block max-sm:before:text-xs max-sm:before:font-normal max-sm:before:text-fg-muted max-sm:before:content-[attr(data-label)]";
const MARK_BOX = "min-h-11 w-20 rounded-lg border bg-field px-2 text-sm text-fg read-only:bg-surface-2 max-sm:w-full";
const parse = (text: string): number | null => (text.trim() === "" || !/^\d+(\.\d{1,2})?$/.test(text.trim()) ? null : Number(text.trim()));

function bandFor(bands: Band[], percent: number): Band | null {
  const top = bands.reduce((m, b) => (b.max > m ? b.max : m), 0);
  return bands.find((b) => (percent >= b.min && percent < b.max) || (percent === top && b.max === top && percent >= b.min)) ?? null;
}

export function EntryPanel({
  branches,
  selectedBranchId,
  onSelectBranch,
  initialArmId,
  initialSubjectId,
  onChanged,
}: {
  branches: BranchChoice[];
  selectedBranchId?: string;
  onSelectBranch?: (id: string) => void;
  initialArmId?: string;
  initialSubjectId?: string;
  /// Marks or a scheme changed here.
  onChanged?: () => void;
}) {
  const [internalBranchId, setInternalBranchId] = useState(branches[0].id);
  const branchId = selectedBranchId ?? internalBranchId;
  const setBranchId = (id: string) => {
    setInternalBranchId(id);
    onSelectBranch?.(id);
  };
  const [options, setOptions] = useState<Option | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [pair, setPair] = useState("");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [cells, setCells] = useState<Record<string, Cells>>({});
  const [initial, setInitial] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useNotice();
  const [pending, setPending] = useState(false);
  // Who takes an optional subject, chosen from the sheet (task 0148).
  const [choosing, setChoosing] = useState(false);
  // The confirmation asked before marks are sent for review (task 0150).
  const [confirming, setConfirming] = useState(false);
  // Which pupils are shown (task 0147). View only: every row is still saved and submitted.
  const [find, setFind] = useState("");
  const [only, setOnly] = useState<MarkFilter>("all");
  const showAll = () => {
    setFind("");
    setOnly("all");
  };

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the options on a branch change is exactly what this effect is for
    setOptions(null);
    setSheet(null);
    setPair("");
    void getJson(`/api/v1/academics/result-sheets/options?branchId=${encodeURIComponent(branchId)}`).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.status === 403 ? "You don't enter marks in this branch." : say(r, "Couldn't load your classes."));
      setError(null);
      const o = r.data as unknown as Option;
      setOptions(o);
      setPeriodId((o.periods.find((p) => p.isCurrent) ?? o.periods[0])?.id ?? "");
      // The class and subject a link asked for, when this person may enter them.
      if (o.pairs.some((p) => p.classArmId === initialArmId && p.subjectId === initialSubjectId))
        setPair(`${initialArmId}|${initialSubjectId}`);
    });
    return () => {
      live = false;
    };
  }, [branchId, initialArmId, initialSubjectId]);

  const [armId, subjectId] = pair.split("|");
  const load = useCallback(async () => {
    if (!periodId || !armId || !subjectId) return setSheet(null);
    const r = await getJson(`/api/v1/academics/result-sheets?periodId=${periodId}&classArmId=${armId}&subjectId=${subjectId}`);
    if (!r.ok) {
      setSheet(null);
      return setError(say(r, "Couldn't load this sheet."));
    }
    setError(null);
    const s = (r.data as unknown as { sheet: Sheet }).sheet;
    setSheet(s);
    const next: Record<string, Cells> = {};
    for (const st of s.students) {
      next[st.id] = {
        parts: s.scheme.components.map((c) => {
          const found = st.result?.parts.find((p) => p.name === c.name);
          return found ? fmt(found.score) : "";
        }),
        exam: st.result ? fmt(st.result.exam) : "",
      };
    }
    setCells(next);
    setInitial(JSON.stringify(next));
  }, [periodId, armId, subjectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the sheet when the choice changes is exactly what this effect is for
    void load();
  }, [load]);

  const dirty = JSON.stringify(cells) !== initial;
  const editable = (st: Sheet["students"][number]) => !st.result || st.result.status === "DRAFT";

  const rows = useMemo(() => {
    if (!sheet) return [];
    return sheet.students.map((st) => {
      const c = cells[st.id] ?? { parts: [], exam: "" };
      const partNums = c.parts.map(parse);
      const examNum = parse(c.exam);
      const filled = c.parts.filter((p) => p.trim() !== "").length + (c.exam.trim() !== "" ? 1 : 0);
      const invalid = [
        ...c.parts.map((p, i) => p.trim() !== "" && (partNums[i] === null || partNums[i]! > sheet.scheme.components[i].max)),
        c.exam.trim() !== "" && (examNum === null || examNum > sheet.scheme.examMax),
      ];
      const complete = filled === c.parts.length + 1 && !invalid.some(Boolean);
      let total: number | null = null;
      let band: Band | null = null;
      if (complete) {
        total = Math.round((partNums.reduce<number>((t, n) => t + (n ?? 0), 0) + (examNum ?? 0)) * 100) / 100;
        band = bandFor(sheet.scale.bands, Math.round((total / sheet.scheme.totalMax) * 10000) / 100);
      }
      return { st, c, invalid, filled, complete, total, band, blank: filled === 0, partial: filled > 0 && !complete };
    });
  }, [sheet, cells]);

  const problems = rows.filter((r) => editable(r.st) && (r.partial || r.invalid.some(Boolean)));
  const shows = (r: (typeof rows)[number]) =>
    showsPupil({ name: r.st.name, admissionNo: r.st.admissionNo, status: r.st.result?.status }, find, only);
  const shown = rows.filter(shows);
  const hiddenProblems = problems.some((r) => !shows(r));

  async function save() {
    if (!sheet || pending || problems.length > 0) return;
    setPending(true);
    setNotice(null);
    const entries = rows
      .filter((r) => editable(r.st) && r.complete)
      .map((r) => ({
        studentId: r.st.id,
        parts: Object.fromEntries(sheet.scheme.components.map((c, i) => [c.name, Number(r.c.parts[i])])),
        exam: Number(r.c.exam),
      }));
    const removeStudentIds = rows.filter((r) => editable(r.st) && r.blank && r.st.result).map((r) => r.st.id);
    const reply = await sendJson("/api/v1/academics/result-sheets", "PUT", {
      periodId,
      classArmId: armId,
      subjectId,
      entries,
      removeStudentIds,
    });
    setPending(false);
    if (!reply.ok) return setNotice({ variant: "error", text: say(reply, "That didn't work.") });
    const d = reply.data as { created: number; updated: number; removed: number };
    setNotice({ variant: "success", text: `Saved: ${d.created} added, ${d.updated} changed, ${d.removed} removed.` });
    onChanged?.();
    await load();
  }

  async function submit() {
    if (!sheet || pending || dirty) return;
    const ids = sheet.students.flatMap((s) => (s.result?.submittable ? [s.result.id] : []));
    if (ids.length === 0) return setConfirming(false);
    setPending(true);
    setNotice(null);
    const reply = await sendJson("/api/v1/academics/results/transition", "POST", { action: "submit", resultIds: ids });
    setPending(false);
    setConfirming(false);
    setNotice(
      reply.ok
        ? { variant: "success", text: `${ids.length} ${ids.length === 1 ? "result" : "results"} submitted for review.` }
        : { variant: "error", text: say(reply, "That didn't work.") },
    );
    if (reply.ok) onChanged?.();
    await load();
  }

  // The arms this person may choose optional subjects for: any for an administrator, their own while the branch lets class teachers.
  const mayChoose =
    sheet !== null &&
    (Boolean(branches.find((b) => b.id === branchId)?.canEdit) || (options?.chooserArmIds ?? []).includes(sheet.classArm.id));
  const drafts = sheet?.students.flatMap((s) => (s.result?.status === "DRAFT" ? [s.result] : [])) ?? [];
  const submitCount = drafts.filter((r) => r.submittable).length;
  // Drafts that stay behind (someone else's, which a teacher cannot submit) and, for an administrator, other people's that go along.
  const staying = drafts.filter((r) => !r.submittable);
  const goingForOthers = drafts.filter((r) => r.submittable && r.enteredBy !== null);
  const namesIn = (list: typeof drafts) => [...new Set(list.map((r) => r.enteredBy).filter(Boolean))].join(", ");
  const unmarked = sheet?.students.filter((s) => !s.result).length ?? 0;
  const setCell = (id: string, patch: (c: Cells) => Cells) => setCells((all) => ({ ...all, [id]: patch(all[id]) }));

  return (
    <div className="space-y-6">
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

      {options && options.pairs.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-fg-muted">
          {branches.find((b) => b.id === branchId)?.canEdit
            ? "Nothing can be entered in this branch yet: no class arm has a subject offered, or there is no active session. Set up classes, arms and subjects on the Academics page."
            : nothingFor(options)}
        </p>
      ) : options && options.periods.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-fg-muted">
          There is no active session with terms yet, so no marks can be entered.
        </p>
      ) : options ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Term"
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            options={options.periods.map((p) => ({ value: p.id, label: `${p.label} · ${p.session}` }))}
          />
          <SelectField
            label="Class and subject"
            value={pair}
            onChange={(e) => {
              setNotice(null);
              showAll();
              setPair(e.target.value);
            }}
            options={[
              { value: "", label: "Choose…" },
              ...options.pairs.map((p) => ({ value: `${p.classArmId}|${p.subjectId}`, label: `${p.armName} · ${p.subjectName}` })),
            ]}
          />
        </div>
      ) : null}

      {sheet && (
        <section aria-labelledby="grid-heading">
          <h2 id="grid-heading" className="text-lg font-semibold tracking-tight text-fg">
            {classLabel(sheet.classArm.classGroupName, sheet.classArm.name)} · {sheet.subject.name}
          </h2>
          <p className="mt-1 text-sm text-fg-muted">
            {sheet.scheme.name}: {sheet.scheme.components.map((c) => `${c.name} ${fmt(c.max)}`).join(", ")}, exam{" "}
            {fmt(sheet.scheme.examMax)} — out of {fmt(sheet.scheme.totalMax)}. The total and grade shown are a preview; the school&apos;s
            record is made when you save.
          </p>
          {sheet.scheme.own && (
            <p className="mt-1 text-sm text-fg-muted">
              This is a scheme written for this subject.
              {sheet.scheme.pending
                ? " It is waiting for approval: marks can be entered and submitted, but not published until it is approved."
                : ""}
            </p>
          )}
          {sheet.scheme.heldBack && (
            <p className="mt-1 text-sm text-fg-muted">
              “{sheet.scheme.heldBack}”, a scheme written for this subject, applies to mark sheets with no marks yet. This one already has
              marks, so it stays as it is.
            </p>
          )}
          {sheet.optional && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2 px-4 py-2">
              <p className="text-sm text-fg-2">
                Optional subject:{" "}
                {sheet.optional.notTaking === 0
                  ? "every pupil of the class takes it."
                  : `${sheet.optional.notTaking} of ${sheet.optional.armSize} pupils do not take it and are not listed.`}
              </p>
              {mayChoose ? (
                <Button variant="secondary" onClick={() => setChoosing(true)} aria-haspopup="dialog">
                  Choose pupils
                </Button>
              ) : (
                <p className="text-xs text-fg-muted">Someone missing? Ask the class teacher or an administrator.</p>
              )}
              <OptionalChooser
                armId={sheet.classArm.id}
                armLabel={classLabel(sheet.classArm.classGroupName, sheet.classArm.name)}
                subjectId={sheet.subject.id}
                open={choosing}
                onClose={() => setChoosing(false)}
                onSaved={() => void load()}
              />
            </div>
          )}
          {sheet.students.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
              {sheet.optional && sheet.optional.armSize > 0
                ? "Nobody has been chosen for this subject yet."
                : "No students are enrolled in this class for this term."}
            </p>
          ) : (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr]">
                <TextField
                  label="Find a pupil"
                  type="search"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  placeholder="Name or admission number"
                  autoComplete="off"
                />
                <SelectField
                  label="Show"
                  value={only}
                  onChange={(e) => setOnly(e.target.value as MarkFilter)}
                  options={MARK_FILTERS.map((f) => ({
                    value: f.value,
                    label: `${f.label} (${f.value === "all" ? rows.length : rows.filter((r) => markGroup(r.st.result?.status) === f.value).length})`,
                  }))}
                />
              </div>
              <p className="mt-2 text-sm text-fg-muted" role="status">
                {shown.length === rows.length
                  ? `${rows.length} ${rows.length === 1 ? "pupil" : "pupils"}`
                  : `Showing ${shown.length} of ${rows.length} pupils`}
                {shown.length !== rows.length && (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={showAll}
                      className="min-h-11 rounded-md px-1 font-semibold text-brand-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      Show all
                    </button>
                  </>
                )}
              </p>
              {shown.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
                  No pupil matches. Marks you have typed are kept.
                </p>
              ) : (
                <div
                  role="region"
                  aria-label="Marks entry"
                  tabIndex={0}
                  className="mt-3 rounded-2xl border border-line bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:overflow-x-auto"
                >
                  <table role="table" className="w-full text-left text-sm max-sm:block sm:min-w-160">
                    <caption className="sr-only">Marks for {sheet.subject.name}</caption>
                    <thead role="rowgroup" className="max-sm:sr-only">
                      <tr role="row" className="text-xs tracking-wide text-fg-2 uppercase">
                        <th role="columnheader" scope="col" className="p-3 font-semibold">
                          Student
                        </th>
                        {sheet.scheme.components.map((c) => (
                          <th role="columnheader" key={c.name} scope="col" className="p-3 font-semibold">
                            {c.name} <span className="font-normal normal-case">/{fmt(c.max)}</span>
                          </th>
                        ))}
                        <th role="columnheader" scope="col" className="p-3 font-semibold">
                          Exam <span className="font-normal normal-case">/{fmt(sheet.scheme.examMax)}</span>
                        </th>
                        <th role="columnheader" scope="col" className="p-3 font-semibold">
                          Total
                        </th>
                        <th role="columnheader" scope="col" className="p-3 font-semibold">
                          Grade
                        </th>
                        <th role="columnheader" scope="col" className="p-3 font-semibold">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup" className="max-sm:block">
                      {shown.map((r) => {
                        const canEdit = editable(r.st);
                        const locked = r.st.result && !canEdit;
                        return (
                          <tr role="row" key={r.st.id} className={`border-t border-line align-top text-fg ${CARD_ROW}`}>
                            <th
                              role="rowheader"
                              scope="row"
                              className="p-3 text-left font-medium max-sm:order-1 max-sm:col-span-2 max-sm:p-0"
                            >
                              {r.st.name}
                            </th>
                            {sheet.scheme.components.map((c, i) => (
                              <td
                                role="cell"
                                key={c.name}
                                data-label={`${c.name} /${fmt(c.max)}`}
                                className={`p-2 max-sm:order-3 max-sm:p-0 ${CARD_LABEL}`}
                              >
                                <input
                                  aria-label={`${r.st.name} ${c.name}`}
                                  inputMode="decimal"
                                  value={r.c.parts[i] ?? ""}
                                  readOnly={!canEdit}
                                  aria-invalid={r.invalid[i] || undefined}
                                  onChange={(e) =>
                                    setCell(r.st.id, (x) => ({ ...x, parts: x.parts.map((p, j) => (j === i ? e.target.value : p)) }))
                                  }
                                  className={`${MARK_BOX} ${r.invalid[i] ? "border-danger-icon" : "border-line"}`}
                                />
                              </td>
                            ))}
                            <td
                              role="cell"
                              data-label={`Exam /${fmt(sheet.scheme.examMax)}`}
                              className={`p-2 max-sm:order-3 max-sm:p-0 ${CARD_LABEL}`}
                            >
                              <input
                                aria-label={`${r.st.name} Exam`}
                                inputMode="decimal"
                                value={r.c.exam}
                                readOnly={!canEdit}
                                aria-invalid={r.invalid[sheet.scheme.components.length] || undefined}
                                onChange={(e) => setCell(r.st.id, (x) => ({ ...x, exam: e.target.value }))}
                                className={`${MARK_BOX} ${r.invalid[sheet.scheme.components.length] ? "border-danger-icon" : "border-line"}`}
                              />
                            </td>
                            <td
                              role="cell"
                              data-label="Total"
                              className={`p-3 tabular-nums max-sm:order-4 max-sm:col-start-1 max-sm:p-0 ${CARD_LABEL}`}
                            >
                              {r.total !== null ? fmt(r.total) : locked ? fmt(r.st.result!.total) : "—"}
                            </td>
                            <td role="cell" data-label="Grade" className={`p-3 font-semibold max-sm:order-4 max-sm:p-0 ${CARD_LABEL}`}>
                              {r.band?.letter ?? (locked ? r.st.result!.gradeLetter : "—")}
                            </td>
                            <td role="cell" className="p-3 text-xs text-fg-muted max-sm:order-2 max-sm:p-0 max-sm:text-right">
                              {r.st.result
                                ? STATUS_LABEL[r.st.result.status]
                                : r.partial || r.invalid.some(Boolean)
                                  ? "Needs attention"
                                  : "Not entered"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          {problems.length > 0 && (
            <p role="status" className="mt-3 text-sm font-semibold text-danger-fg">
              {problems.length} {problems.length === 1 ? "student has" : "students have"} missing or out-of-range marks:{" "}
              {problems
                .slice(0, 3)
                .map((p) => p.st.name)
                .join(", ")}
              {problems.length > 3 ? "…" : ""}. Fill every part and the exam, or clear the row.
              {hiddenProblems ? " Some are hidden by the search or filter: choose Show all." : ""}
            </p>
          )}
          {sheet.students.length > 0 && (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={save} disabled={!dirty || problems.length > 0} loading={pending}>
                Save drafts
              </Button>
              <Button onClick={() => setConfirming(true)} disabled={dirty || submitCount === 0 || pending} aria-haspopup="dialog">
                Submit {submitCount > 0 ? submitCount : ""} for review
              </Button>
            </div>
          )}
          {staying.length > 0 && (
            <p className="mt-2 text-sm text-fg-muted sm:text-right">
              {staying.length === 1 ? "1 draft was" : `${staying.length} drafts were`} entered by {namesIn(staying)}: theirs to submit (an
              administrator can too).
            </p>
          )}
          <Dialog
            open={confirming}
            onClose={() => setConfirming(false)}
            title={`Submit ${submitCount} ${submitCount === 1 ? "result" : "results"} for review?`}
            description={`${classLabel(sheet.classArm.classGroupName, sheet.classArm.name)} · ${sheet.subject.name} · ${sheet.period.label}, ${sheet.period.session}`}
          >
            <div className="space-y-4">
              <p className="text-sm text-fg">
                After this the marks can&apos;t be changed unless they are sent back to be corrected. Check them before you submit.
              </p>
              {(unmarked > 0 || staying.length > 0 || goingForOthers.length > 0 || shown.length !== rows.length) && (
                <ul className="list-disc space-y-1 rounded-xl border border-line bg-surface-2 py-3 pr-3 pl-8 text-sm text-fg-2">
                  {unmarked > 0 && (
                    <li>
                      {unmarked === 1 ? "1 pupil has" : `${unmarked} pupils have`} no marks and {unmarked === 1 ? "is" : "are"} not
                      included.
                    </li>
                  )}
                  {staying.length > 0 && (
                    <li>
                      {staying.length === 1 ? "1 draft" : `${staying.length} drafts`} entered by {namesIn(staying)} stay as drafts.
                    </li>
                  )}
                  {goingForOthers.length > 0 && (
                    <li>
                      Includes {goingForOthers.length} entered by {namesIn(goingForOthers)}.
                    </li>
                  )}
                  {shown.length !== rows.length && <li>Pupils hidden by your search or filter are included.</li>}
                </ul>
              )}
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button variant="ghost" data-initial-focus onClick={() => setConfirming(false)} disabled={pending}>
                  Cancel
                </Button>
                <Button onClick={submit} loading={pending}>
                  Submit for review
                </Button>
              </div>
            </div>
          </Dialog>
        </section>
      )}
      {subjectId && options && (
        <TeacherSchemePanel
          key={`${branchId}-${subjectId}`}
          branchId={branchId}
          subjectId={subjectId}
          subjectName={options.pairs.find((p) => p.subjectId === subjectId)?.subjectName ?? "this subject"}
          onChanged={() => {
            void load();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}
