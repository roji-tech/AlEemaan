"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { getJson, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { Dialog } from "@/components/ui/Dialog";
import { SegmentedField } from "@/components/ui/SegmentedField";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toaster";
import { ChoiceGrid, PupilCards, type ChooserPupil, type ViewProps } from "@/components/teaching/OptionalViews";
import { addPrevious, copyChoices, type CategoryLimits } from "@/lib/academics/choice-rules";

// Who takes an arm's optional subjects (task 0148), from the class page, the mark sheet and a pupil's file. Only what changed is saved, one choice at a time, so two people working at once
// do not undo each other. With `pupilId`, the one pupil's subjects; otherwise the whole class, by subject, by pupil or as a grid (task 0162). Presentation only: the API decides.

type Data = {
  session: string | null;
  mayChoose: boolean;
  subjects: { id: string; name: string }[];
  required: number;
  category: CategoryLimits | null;
  pupils: ChooserPupil[];
};
type View = "subject" | "pupil" | "grid";
const VIEWS = [
  { value: "subject", label: "By subject" },
  { value: "pupil", label: "By pupil" },
  { value: "grid", label: "Grid" },
];
const key = (studentId: string, subjectId: string) => `${studentId}|${subjectId}`;

export function OptionalChooser({
  armId,
  armLabel,
  open,
  subjectId: asked,
  pupilId,
  onClose,
  onSaved,
}: {
  armId: string;
  armLabel: string;
  open: boolean;
  /// The subject to start on.
  subjectId?: string;
  /// Only this pupil: a list of the subjects instead of a list of pupils.
  pupilId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { notify } = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [subjectId, setSubjectId] = useState("");
  const [view, setView] = useState<View>("subject");
  const viewName = useId();
  const [find, setFind] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const reply = await getJson(`/api/v1/academics/arms/${encodeURIComponent(armId)}/optional-subjects`);
    if (!reply.ok) return setError(reply.message ?? "Couldn't load the choices.");
    const found = reply.data as unknown as Data;
    setData(found);
    setChosen(new Set(found.pupils.flatMap((p) => p.chosen.map((s) => key(p.id, s)))));
    setSubjectId((was) => was || (found.subjects.find((s) => s.id === asked) ?? found.subjects[0])?.id || "");
    setError(null);
  }, [armId, asked]);

  // Read afresh each time the window opens.
  const [shown, setShown] = useState(false);
  if (open !== shown) {
    setShown(open);
    if (open) {
      setData(null);
      setSubjectId("");
      setView("subject");
      setFind("");
      setError(null);
    }
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading when the window opens is exactly what this effect is for
    if (open) void load();
  }, [open, load]);

  const saved = new Set(data?.pupils.flatMap((p) => p.chosen.map((s) => key(p.id, s))) ?? []);
  const add = [...chosen].filter((k) => !saved.has(k));
  const remove = [...saved].filter((k) => !chosen.has(k));
  const changes = add.length + remove.length;
  const link = (k: string) => {
    const [studentId, subject] = k.split("|");
    return { studentId, subjectId: subject };
  };
  const toggle = (keys: string[], on: boolean) =>
    setChosen((was) => {
      const next = new Set(was);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });

  async function save() {
    if (busy || changes === 0) return onClose();
    setBusy(true);
    setError(null);
    const reply = await sendJson(`/api/v1/academics/arms/${encodeURIComponent(armId)}/optional-subjects`, "PUT", {
      add: add.map(link),
      remove: remove.map(link),
    });
    setBusy(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    notify({ variant: "success", text: "Optional subjects saved." });
    onSaved();
    onClose();
  }

  const subject = data?.subjects.find((s) => s.id === subjectId);
  const pupil = pupilId ? data?.pupils.find((p) => p.id === pupilId) : undefined;
  const listed = (data?.pupils ?? []).filter((p) => `${p.name} ${p.admissionNo}`.toLowerCase().includes(find.trim().toLowerCase()));
  const may = data?.mayChoose ?? false;
  const held = "has marks not published yet";
  const lastSession = !!data && chosen.size < addPrevious(chosen, data.pupils).size;
  const search = <TextField label="Find a pupil" type="search" value={find} onChange={(e) => setFind(e.target.value)} autoComplete="off" />;
  const views: ViewProps | null = data && {
    subjects: data.subjects,
    listed,
    required: data.required,
    category: data.category,
    chosen,
    saved,
    may,
    busy,
    toggle,
  };

  const row = (k: string, label: ReactNode, locked: boolean) => (
    <li key={k}>
      <CheckboxField
        label={
          <>
            {label}
            {locked && <span className="block text-xs text-fg-muted">Taken: {held}</span>}
          </>
        }
        checked={chosen.has(k)}
        disabled={!may || busy || (locked && saved.has(k))}
        onChange={(e) => toggle([k], e.target.checked)}
      />
    </li>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Optional subjects"
      description={pupil ? `${pupil.name} · ${armLabel}` : `${armLabel}${data?.session ? ` · ${data.session}` : ""}`}
      wide={!pupilId && view === "pupil"}
      extraWide={!pupilId && view === "grid"}
    >
      <div className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {!data ? (
          !error && (
            <p className="text-sm text-fg-muted" aria-busy="true">
              Loading…
            </p>
          )
        ) : !data.session ? (
          <p className="text-sm text-fg-muted">This branch has no active session, so nothing can be chosen.</p>
        ) : data.subjects.length === 0 ? (
          <p className="text-sm text-fg-muted">This class studies no optional subject.</p>
        ) : pupilId ? (
          !pupil ? (
            <p className="text-sm text-fg-muted">This pupil is not in this class in the active session.</p>
          ) : (
            <fieldset>
              <legend className="text-sm font-semibold text-fg">Takes</legend>
              <ul>{data.subjects.map((s) => row(key(pupil.id, s.id), s.name, pupil.held.includes(s.id)))}</ul>
            </fieldset>
          )
        ) : (
          <>
            {data.pupils.length > 0 && (
              <SegmentedField label="View" name={viewName} value={view} options={VIEWS} onChange={(v) => setView(v as View)} />
            )}
            {may && lastSession && (
              <Button variant="secondary" onClick={() => setChosen((was) => addPrevious(was, data.pupils))} disabled={busy}>
                Add last session&apos;s choices
              </Button>
            )}
            {view !== "subject" && search}
            {view === "pupil" && (
              <PupilCards
                {...views!}
                everyone={data.pupils}
                copy={(sourceId, targetIds) =>
                  setChosen((was) =>
                    copyChoices(
                      was,
                      sourceId,
                      data.pupils.filter((p) => targetIds.includes(p.id)),
                      data.subjects.map((s) => s.id),
                    ),
                  )
                }
              />
            )}
            {view === "grid" && <ChoiceGrid {...views!} />}
            {view === "subject" && (
              <>
                {data.subjects.length > 1 && (
                  <SelectField
                    label="Subject"
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    options={data.subjects.map((s) => ({ value: s.id, label: s.name }))}
                  />
                )}
                {search}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-fg-muted" role="status">
                    {data.pupils.filter((p) => chosen.has(key(p.id, subjectId))).length} of {data.pupils.length} take {subject?.name}
                  </p>
                  {may && (
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        onClick={() =>
                          toggle(
                            listed.map((p) => key(p.id, subjectId)),
                            true,
                          )
                        }
                      >
                        Tick all shown
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          toggle(
                            listed.filter((p) => !p.held.includes(subjectId)).map((p) => key(p.id, subjectId)),
                            false,
                          )
                        }
                      >
                        Clear shown
                      </Button>
                    </div>
                  )}
                </div>
                <fieldset className="min-w-0">
                  <legend className="sr-only">Pupils who take {subject?.name}</legend>
                  <ul className="max-h-72 overflow-y-auto rounded-xl border border-line px-3">
                    {listed.length === 0 && <li className="py-3 text-sm text-fg-muted">No pupil matches.</li>}
                    {listed.map((p) =>
                      row(
                        key(p.id, subjectId),
                        <>
                          {p.name} <span className="text-xs text-fg-muted">{p.admissionNo}</span>
                        </>,
                        p.held.includes(subjectId),
                      ),
                    )}
                  </ul>
                </fieldset>
              </>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {may && (
            <p className="mr-auto text-sm text-fg-muted" aria-live="polite">
              {changes === 0 ? "No changes yet" : changes === 1 ? "1 change" : `${changes} changes`}
            </p>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {may ? "Cancel" : "Close"}
          </Button>
          {may && (
            <Button onClick={() => void save()} loading={busy} disabled={changes === 0}>
              Save
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
