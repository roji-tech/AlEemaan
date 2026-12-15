"use client";

import { useEffect, useState } from "react";
import { getJson, GENERIC_ERROR } from "@/components/auth/postJson";
import { initialsOf } from "@/components/shell/nav";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { MAX_CHILDREN_AT_ONCE, type ChosenPupil, type PupilChoice } from "./model";
import { RelationshipField } from "./RelationshipField";

// Choosing several pupils for one guardian (task 0185): search by name or admission number, add each, say the relationship and whether this guardian is the main contact. The server answers
// only with pupils the caller may change, and checks every one again when they are sent.

const where = (p: PupilChoice) => [p.className, p.branchName].filter(Boolean).join(" · ");

function Pupil({ pupil }: { pupil: PupilChoice }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <Avatar initials={initialsOf(pupil.name, pupil.name)} src={pupil.photoUrl} size="sm" />
      <div className="min-w-0">
        <p className="font-semibold wrap-break-word text-fg">{pupil.name}</p>
        <p className="text-xs wrap-break-word text-fg-muted">
          <span className="font-mono">{pupil.admissionNo}</span>
          {where(pupil) ? ` · ${where(pupil)}` : ""}
        </p>
        <p className="text-xs wrap-break-word text-fg-muted">
          {pupil.guardians.length > 0 ? `Guardians now: ${pupil.guardians.join(", ")}` : "No other guardian yet"}
        </p>
      </div>
    </div>
  );
}

export function PupilPicker({
  chosen,
  onChange,
  guardianId,
}: {
  chosen: ChosenPupil[];
  onChange: (chosen: ChosenPupil[]) => void;
  /// The guardian the pupils are for, when they exist already: their children show as linked.
  guardianId?: string;
}) {
  const [q, setQ] = useState("");
  // The answer is kept with the words it answers, so an older one is never shown under newer words.
  const [answer, setAnswer] = useState<{ q: string; branch: string; pupils: PupilChoice[]; error: string | null } | null>(null);
  const asked = q.trim();
  // The branches the caller administers (task 0189): a filter when there are several. The search covers all of them unless one is chosen.
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [branchId, setBranchId] = useState("");

  useEffect(() => {
    let stale = false;
    void getJson("/api/v1/guardians/pupils").then((reply) => {
      if (!stale && reply.ok) setBranches(reply.data!.branches as { id: string; name: string }[]);
    });
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    if (asked.length < 2) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const reply = await getJson(
        `/api/v1/guardians/pupils?q=${encodeURIComponent(asked)}${guardianId ? `&guardianId=${encodeURIComponent(guardianId)}` : ""}${branchId ? `&branchId=${encodeURIComponent(branchId)}` : ""}`,
      );
      if (stale) return;
      setAnswer(
        reply.ok
          ? { q: asked, branch: branchId, pupils: reply.data!.pupils as PupilChoice[], error: null }
          : { q: asked, branch: branchId, pupils: [], error: reply.message ?? GENERIC_ERROR },
      );
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked, guardianId, branchId]);

  const found = asked.length >= 2 && answer?.q === asked && answer.branch === branchId ? answer : null;
  const full = chosen.length >= MAX_CHILDREN_AT_ONCE;
  const change = (id: string, patch: Partial<ChosenPupil>) => onChange(chosen.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  // A brother or sister usually has the same relationship: a newly added pupil starts with the last one chosen.
  const add = (pupil: PupilChoice) =>
    onChange([
      ...chosen,
      { ...pupil, relationship: chosen.at(-1)?.relationship ?? "", relationshipNote: chosen.at(-1)?.relationshipNote ?? "", isMain: false },
    ]);

  // Every pupil shown that is not chosen or linked already, as many as still fit.
  const addable = (found?.pupils ?? [])
    .filter((p) => !p.linked && !chosen.some((c) => c.id === p.id))
    .slice(0, MAX_CHILDREN_AT_ONCE - chosen.length);
  const addAll = () => {
    let last = chosen.at(-1);
    const more: ChosenPupil[] = [];
    for (const pupil of addable) {
      last = { ...pupil, relationship: last?.relationship ?? "", relationshipNote: last?.relationshipNote ?? "", isMain: false };
      more.push(last);
    }
    onChange([...chosen, ...more]);
  };

  return (
    <div className="space-y-3">
      {branches.length > 1 && (
        <SelectField
          label="Branch"
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          options={[{ value: "", label: "All my branches" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]}
          hint="Pupils of different branches can be added to the same guardian."
        />
      )}
      <TextField
        label="Find a pupil"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        // Enter searches as typing does; it must not send the form around this box.
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        maxLength={100}
        autoComplete="off"
        data-no-initial-focus
        hint="Name or admission number. Add every child of this guardian, one after another."
      />
      <p className="sr-only" role="status">
        {found && !found.error ? `${found.pupils.length} ${found.pupils.length === 1 ? "pupil" : "pupils"} found` : ""}
      </p>
      {found?.error && <p className="text-sm text-danger-fg">{found.error}</p>}
      {found && !found.error && found.pupils.length === 0 && <p className="text-sm text-fg-muted">No pupil matches.</p>}
      {addable.length > 1 && (
        <div>
          <Button variant="secondary" onClick={addAll}>
            Add all shown ({addable.length})
          </Button>
        </div>
      )}
      {found && found.pupils.length > 0 && (
        <ul
          aria-label="Pupils found"
          // A region that scrolls must be reachable by keyboard.
          tabIndex={0}
          className="max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {found.pupils.map((p) => {
            const taken = chosen.some((c) => c.id === p.id);
            return (
              <li key={p.id} className="flex items-center gap-3 p-3">
                <Pupil pupil={p} />
                {p.linked ? (
                  <span className="shrink-0 text-xs font-semibold text-fg-muted">Already linked</span>
                ) : (
                  <Button variant="secondary" disabled={taken || full} onClick={() => add(p)} aria-label={`Add ${p.name}`}>
                    {taken ? "Added" : "Add"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {chosen.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-fg-2 uppercase">
            Chosen ({chosen.length}
            {full ? ", the most at once" : ""})
          </p>
          <ul aria-label="Chosen pupils" className="space-y-2">
            {chosen.map((p) => (
              <li key={p.id} className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
                <div className="flex items-start gap-3">
                  <Pupil pupil={p} />
                  <Button
                    variant="ghost"
                    onClick={() => onChange(chosen.filter((c) => c.id !== p.id))}
                    aria-label={`Remove ${p.name} from the list`}
                  >
                    Remove
                  </Button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <RelationshipField
                      label={`Relationship to ${p.name}`}
                      value={p.relationship}
                      note={p.relationshipNote ?? ""}
                      onChange={(relationship, relationshipNote) => change(p.id, { relationship, relationshipNote })}
                    />
                  </div>
                  {p.guardians.length > 0 ? (
                    <CheckboxField
                      label="Make main contact"
                      checked={p.isMain}
                      onChange={(e) => change(p.id, { isMain: e.target.checked })}
                    />
                  ) : (
                    <p className="flex min-h-11 items-center text-sm text-fg-muted">Will be the main contact</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
