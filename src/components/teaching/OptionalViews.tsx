"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { SwitchField } from "@/components/ui/SwitchField";
import { choiceKey, limitWarning, type CategoryLimits } from "@/lib/academics/choice-rules";

// The pupil chooser's two whole-class views (task 0162): a card per pupil, and a grid of pupils by subject. They only tick; the window saves. A saved choice that an unpublished mark holds
// can't be taken off here (the API refuses it too).

export type ChooserSubject = { id: string; name: string };
export type ChooserPupil = { id: string; name: string; admissionNo: string; chosen: string[]; previous: string[]; held: string[] };

export type ViewProps = {
  subjects: ChooserSubject[];
  /// The pupils the search leaves.
  listed: ChooserPupil[];
  /// How many subjects every pupil of the arm takes, and the category's fewest and most.
  required: number;
  category: CategoryLimits | null;
  chosen: ReadonlySet<string>;
  saved: ReadonlySet<string>;
  may: boolean;
  busy: boolean;
  toggle: (keys: string[], on: boolean) => void;
};

const HELD = "Taken: has marks not published yet";

const holds = (p: ChooserPupil, subjectId: string, saved: ReadonlySet<string>) =>
  p.held.includes(subjectId) && saved.has(choiceKey(p.id, subjectId));

/// "9 subjects", with the category's warning beside it when there is one.
function Count({ pupil, view }: { pupil: ChooserPupil; view: ViewProps }) {
  const count = view.required + view.subjects.filter((s) => view.chosen.has(choiceKey(pupil.id, s.id))).length;
  const warning = limitWarning(count, view.category);
  return (
    <span className="block text-xs font-normal text-fg-muted">
      {count} {count === 1 ? "subject" : "subjects"}
      {warning && <span className="font-medium text-warn-fg"> · {warning}</span>}
    </span>
  );
}

export function PupilCards(view: ViewProps & { everyone: ChooserPupil[]; copy: (sourceId: string, targetIds: string[]) => void }) {
  const [from, setFrom] = useState<string | null>(null);
  const source = view.everyone.find((p) => p.id === from);
  if (source) return <CopyTo view={view} source={source} done={() => setFrom(null)} />;

  if (view.listed.length === 0) return <p className="text-sm text-fg-muted">No pupil matches.</p>;
  return (
    <ul className="max-h-[55dvh] space-y-3 overflow-y-auto">
      {view.listed.map((p) => (
        <li key={p.id}>
          <fieldset className="min-w-0 rounded-xl border border-line px-3 pt-2 pb-1">
            <legend className="sr-only">{p.name}</legend>
            <p className="text-sm font-semibold text-fg">
              {p.name} <span className="text-xs font-normal text-fg-muted">{p.admissionNo}</span>
              <Count pupil={p} view={view} />
            </p>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {view.subjects.map((s) => (
                <SwitchField
                  key={s.id}
                  label={
                    <>
                      {s.name}
                      {p.held.includes(s.id) && <span className="block text-xs text-fg-muted">{HELD}</span>}
                    </>
                  }
                  checked={view.chosen.has(choiceKey(p.id, s.id))}
                  disabled={!view.may || view.busy || holds(p, s.id, view.saved)}
                  onChange={(e) => view.toggle([choiceKey(p.id, s.id)], e.target.checked)}
                />
              ))}
            </div>
            {view.may && view.everyone.length > 1 && (
              <Button variant="ghost" onClick={() => setFrom(p.id)}>
                Copy to others<span className="sr-only">: {p.name}</span>
              </Button>
            )}
          </fieldset>
        </li>
      ))}
    </ul>
  );
}

/// Who else should take what this pupil takes.
function CopyTo({
  view,
  source,
  done,
}: {
  view: ViewProps & { everyone: ChooserPupil[]; copy: (sourceId: string, targetIds: string[]) => void };
  source: ChooserPupil;
  done: () => void;
}) {
  const [targets, setTargets] = useState<ReadonlySet<string>>(new Set());
  const others = view.listed.filter((p) => p.id !== source.id);
  const names = view.subjects.filter((s) => view.chosen.has(choiceKey(source.id, s.id))).map((s) => s.name);
  return (
    <fieldset className="min-w-0 space-y-2 rounded-xl border border-line p-3">
      <legend className="sr-only">Copy {source.name}&apos;s optional subjects</legend>
      <p className="text-sm text-fg">
        Give these pupils the same optional subjects as <strong>{source.name}</strong>: {names.length > 0 ? names.join(", ") : "none"}.
      </p>
      <ul className="max-h-[40dvh] overflow-y-auto">
        {others.map((p) => (
          <li key={p.id}>
            <CheckboxField
              label={
                <>
                  {p.name} <span className="text-xs text-fg-muted">{p.admissionNo}</span>
                </>
              }
              checked={targets.has(p.id)}
              onChange={(e) =>
                setTargets((was) => {
                  const next = new Set(was);
                  if (e.target.checked) next.add(p.id);
                  else next.delete(p.id);
                  return next;
                })
              }
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={() => setTargets(new Set(others.map((p) => p.id)))}>
          Everyone shown
        </Button>
        <Button variant="ghost" onClick={done}>
          Back
        </Button>
        <Button
          variant="secondary"
          disabled={targets.size === 0}
          onClick={() => {
            view.copy(source.id, [...targets]);
            done();
          }}
        >
          Copy to {targets.size} {targets.size === 1 ? "pupil" : "pupils"}
        </Button>
      </div>
      <p className="text-xs text-fg-muted">Nothing is saved until you press Save. A subject with unpublished marks stays.</p>
    </fieldset>
  );
}

export function ChoiceGrid(view: ViewProps) {
  const { subjects, listed, chosen, saved, may, busy, toggle } = view;
  // A whole column or row: ticking takes all; clearing leaves what unpublished marks hold.
  const all = (pairs: [ChooserPupil, string][]) => pairs.length > 0 && pairs.every(([p, s]) => chosen.has(choiceKey(p.id, s)));
  const set = (pairs: [ChooserPupil, string][], on: boolean) =>
    toggle(
      pairs.filter(([p, s]) => on || !holds(p, s, saved)).map(([p, s]) => choiceKey(p.id, s)),
      on,
    );

  if (listed.length === 0) return <p className="text-sm text-fg-muted">No pupil matches.</p>;
  return (
    <div
      role="region"
      aria-label="Choices grid"
      tabIndex={0}
      className="max-h-[55dvh] overflow-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 left-0 z-20 border-b border-line bg-surface px-3 py-2 text-left align-bottom text-xs font-semibold text-fg-muted"
            >
              Pupil
            </th>
            {subjects.map((s) => {
              const column = listed.map((p): [ChooserPupil, string] => [p, s.id]);
              return (
                <th
                  key={s.id}
                  scope="col"
                  className="sticky top-0 z-10 min-w-20 border-b border-line bg-surface px-2 py-2 align-bottom text-xs font-semibold text-fg"
                >
                  <span className="flex flex-col items-center gap-1 text-center">
                    {s.name}
                    {may && (
                      <CheckboxField
                        className="!gap-0"
                        label={<span className="sr-only">Everyone shown takes {s.name}</span>}
                        checked={all(column)}
                        disabled={busy}
                        onChange={(e) => set(column, e.target.checked)}
                      />
                    )}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {listed.map((p) => {
            const row = subjects.map((s): [ChooserPupil, string] => [p, s.id]);
            return (
              <tr key={p.id}>
                <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-3 text-left font-semibold text-fg">
                  <span className="flex items-center gap-2">
                    {may && (
                      <CheckboxField
                        className="!gap-0"
                        label={<span className="sr-only">{p.name} takes every subject here</span>}
                        checked={all(row)}
                        disabled={busy}
                        onChange={(e) => set(row, e.target.checked)}
                      />
                    )}
                    <span className="block max-w-40 min-w-28 py-1">
                      {p.name}
                      <Count pupil={p} view={view} />
                    </span>
                  </span>
                </th>
                {subjects.map((s) => (
                  <td key={s.id} className="border-b border-line px-2 text-center">
                    <span className="inline-flex">
                      <CheckboxField
                        className="!gap-0"
                        label={
                          <span className="sr-only">
                            {p.name} takes {s.name}
                            {p.held.includes(s.id) ? `. ${HELD}` : ""}
                          </span>
                        }
                        title={p.held.includes(s.id) ? HELD : undefined}
                        checked={chosen.has(choiceKey(p.id, s.id))}
                        disabled={!may || busy || holds(p, s.id, saved)}
                        onChange={(e) => toggle([choiceKey(p.id, s.id)], e.target.checked)}
                      />
                    </span>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
