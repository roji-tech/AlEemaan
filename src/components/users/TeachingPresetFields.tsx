"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { SelectField } from "@/components/ui/SelectField";
import { getJson } from "@/components/auth/postJson";
import { classLabel } from "@/lib/academics/class-label";
import { MAX_PRESET_ARMS, type TeachingPreset } from "@/lib/invitations/teaching-rules";
import { studiedByArm, type SubjectRule } from "@/lib/academics/arm-subjects-rules";

// "Classes and subjects" on the Invite someone dialog (task 0172): the classes a teacher will be class teacher of and the subjects they will teach there, set up when they accept. Only what can be
// given is ever offered: the lists come from the branch's LIVE classes and arms (an archived one is not in the answer) and the subjects each class studies (live subjects only), so a class or a
// subject that does not exist or is archived cannot be picked. The server asks again when the invitation is made and again when it is accepted (a race, a stale tab), and says so in words.

/// One line of the form: a class arm, whether the person is its class teacher, and the subjects they teach there.
export type PresetRow = { key: number; armId: string; classTeacher: boolean; subjectIds: string[] };

let nextKey = 0;
export const newPresetRow = (): PresetRow => ({ key: ++nextKey, armId: "", classTeacher: false, subjectIds: [] });

/// What to send: the lines that name a class and give it something to do; a line with no class chosen is left out.
export function presetOf(rows: readonly PresetRow[]): TeachingPreset | undefined {
  const arms = rows
    .filter((r) => r.armId !== "" && (r.classTeacher || r.subjectIds.length > 0))
    .map((r) => ({ classArmId: r.armId, classTeacher: r.classTeacher, subjectIds: r.subjectIds }));
  return arms.length > 0 ? { arms } : undefined;
}

/// A sentence when a line is half done: a class with nothing to do there, or a task with no class.
export function presetProblem(rows: readonly PresetRow[]): string | null {
  for (const r of rows) {
    if (r.armId === "" && (r.classTeacher || r.subjectIds.length > 0)) return "Choose the class for each line, or remove the line.";
    if (r.armId !== "" && !r.classTeacher && r.subjectIds.length === 0)
      return "For each class, tick class teacher or at least one subject, or remove the line.";
  }
  return null;
}

type Arm = { id: string; label: string; subjectIds: string[] };
type Loaded = { branchId: string; arms: Arm[]; subjectNames: ReadonlyMap<string, string> } | { branchId: string; failed: true };

type ClassGroupAnswer = {
  name: string;
  subjectIds: string[];
  subjectRules?: SubjectRule[];
  arms: { id: string; name: string; isDefault?: boolean; categoryId?: string | null }[];
};

export function TeachingPresetFields({
  branchId,
  rows,
  onRows,
  error,
  disabled,
}: {
  branchId: string;
  rows: PresetRow[];
  onRows: (rows: PresetRow[]) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const headingId = useId();
  const active = rows.length > 0;

  // The branch's live classes and subjects, fetched once the section is opened (and again for another branch).
  useEffect(() => {
    if (!active || !branchId) return;
    const controller = new AbortController();
    const query = `branchId=${encodeURIComponent(branchId)}`;
    void Promise.all([
      getJson(`/api/v1/academics/class-groups?${query}`, controller.signal),
      getJson(`/api/v1/academics/subjects?${query}`, controller.signal),
    ]).then(([classes, subjects]) => {
      if (controller.signal.aborted) return;
      if (!classes.ok || !subjects.ok) return setLoaded({ branchId, failed: true });
      const subjectNames = new Map((subjects.data!.subjects as { id: string; name: string }[]).map((s) => [s.id, s.name]));
      const arms = (classes.data!.classGroups as ClassGroupAnswer[]).flatMap((c) =>
        c.arms.map((a) => ({
          id: a.id,
          label: classLabel(c.name, a),
          // Only subjects that are live (known to the subjects list), in the order of their names.
          // ...and only those the arm studies: a subject can be set for some categories of arm only (task 0162).
          subjectIds: studiedByArm(c.subjectIds, c.subjectRules, a.categoryId)
            .filter((id) => subjectNames.has(id))
            .sort((x, y) => subjectNames.get(x)!.localeCompare(subjectNames.get(y)!)),
        })),
      );
      setLoaded({ branchId, arms, subjectNames });
    });
    return () => controller.abort();
  }, [active, branchId]);

  const ready = loaded && loaded.branchId === branchId ? loaded : null;
  const failed = ready !== null && "failed" in ready;
  const data = ready && !("failed" in ready) ? ready : null;
  const taken = useMemo(() => new Set(rows.map((r) => r.armId).filter(Boolean)), [rows]);

  const change = (key: number, patch: Partial<PresetRow>) => onRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  if (!active) {
    return (
      <div className="-mt-1">
        <Button variant="ghost" className="px-2" onClick={() => onRows([newPresetRow()])} disabled={disabled}>
          Preset classes and subjects
        </Button>
        <p className="px-2 text-xs text-fg-muted">
          Optional. Set when they accept: the classes they are class teacher of and the subjects they teach.
        </p>
      </div>
    );
  }

  return (
    <fieldset
      className="min-w-0 space-y-3 rounded-xl border border-line bg-surface-2 p-3"
      aria-describedby={error ? `${headingId}-error` : undefined}
    >
      <legend id={headingId} className="px-1 text-xs font-semibold tracking-wide text-fg-2 uppercase">
        Classes and subjects (optional)
      </legend>
      <p className="text-xs text-fg-muted">
        Set up when they accept. Only live classes and the subjects each class studies are listed. A class that already has a class teacher
        keeps them: this person joins as one of its class teachers.
      </p>
      {!ready ? (
        <p className="text-sm text-fg-muted" aria-busy="true">
          Loading the classes…
        </p>
      ) : failed ? (
        <p role="alert" className="text-sm font-medium text-danger-text">
          Couldn&apos;t load this branch&apos;s classes. Close this section and open it again, or leave the classes out.
        </p>
      ) : data!.arms.length === 0 ? (
        <p className="text-sm text-fg-muted">This branch has no classes yet. Add them under Academics, or leave this out.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, index) => {
            const arm = data!.arms.find((a) => a.id === row.armId);
            const options = data!.arms.filter((a) => a.id === row.armId || !taken.has(a.id));
            return (
              <li key={row.key} className="min-w-0 space-y-1 rounded-lg border border-line bg-surface p-3">
                <div className="grid items-end gap-2 sm:grid-cols-[1fr_auto]">
                  <SelectField
                    label={`Class ${index + 1}`}
                    value={row.armId}
                    onChange={(e) => change(row.key, { armId: e.target.value, subjectIds: [] })}
                    options={[{ value: "", label: "Choose a class" }, ...options.map((a) => ({ value: a.id, label: a.label }))]}
                    disabled={disabled}
                  />
                  <Button variant="ghost" onClick={() => onRows(rows.filter((r) => r.key !== row.key))} disabled={disabled}>
                    Remove
                  </Button>
                </div>
                {arm && (
                  <>
                    <CheckboxField
                      label="Class teacher of this class"
                      checked={row.classTeacher}
                      onChange={(e) => change(row.key, { classTeacher: e.target.checked })}
                      disabled={disabled}
                    />
                    {arm.subjectIds.length === 0 ? (
                      <p className="text-xs text-fg-muted">This class studies no subjects yet, so only the class teacher switch applies.</p>
                    ) : (
                      <div role="group" aria-label={`Subjects taught in ${arm.label}`} className="min-w-0">
                        <p className="text-xs font-semibold tracking-wide text-fg-2 uppercase">Subjects they teach here</p>
                        <ul className="grid gap-x-6 sm:grid-cols-2">
                          {arm.subjectIds.map((id) => (
                            <li key={id}>
                              <CheckboxField
                                label={data!.subjectNames.get(id)}
                                checked={row.subjectIds.includes(id)}
                                onChange={(e) =>
                                  change(row.key, {
                                    subjectIds: e.target.checked ? [...row.subjectIds, id] : row.subjectIds.filter((s) => s !== id),
                                  })
                                }
                                disabled={disabled}
                              />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {data && data.arms.length > 0 && (
          <Button
            variant="secondary"
            onClick={() => onRows([...rows, newPresetRow()])}
            disabled={disabled || rows.length >= MAX_PRESET_ARMS || rows.length >= data.arms.length}
          >
            Add a class
          </Button>
        )}
        <Button variant="ghost" onClick={() => onRows([])} disabled={disabled}>
          Leave the classes out
        </Button>
      </div>
      {error && (
        <p id={`${headingId}-error`} role="alert" className="text-sm font-medium text-danger-text">
          {error}
        </p>
      )}
    </fieldset>
  );
}
