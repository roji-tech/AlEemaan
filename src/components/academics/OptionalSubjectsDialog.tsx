"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getJson, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SwitchField } from "@/components/ui/SwitchField";
import { armLabel } from "@/lib/academics/class-label";

// Which of a class's subjects are optional (task 0148), for an administrator, from the Classes tab. A switch takes effect at once; turning a subject optional first asks who starts ticked.
// Who takes each is then chosen on each arm's class page. The API decides who may.

type Data = {
  session: string | null;
  arms: { id: string; name: string; isDefault: boolean }[];
  subjects: { id: string; name: string; optional: boolean; byCategory?: boolean; chosen: number }[];
};

export function OptionalSubjectsDialog({ classGroup, onClose }: { classGroup: { id: string; name: string } | null; onClose: () => void }) {
  return (
    <Dialog
      open={classGroup !== null}
      onClose={onClose}
      title={classGroup ? `Optional subjects for ${classGroup.name}` : "Optional subjects"}
    >
      {classGroup && <Body key={classGroup.id} classGroup={classGroup} onClose={onClose} />}
    </Dialog>
  );
}

function Body({ classGroup, onClose }: { classGroup: { id: string; name: string }; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const url = `/api/v1/academics/class-groups/${encodeURIComponent(classGroup.id)}/optional-subjects`;

  const load = useCallback(async () => {
    const reply = await getJson(url);
    if (!reply.ok) return setError(reply.message ?? "Couldn't load the subjects.");
    setData(reply.data as unknown as Data);
  }, [url]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading when the window opens is exactly what this effect is for
    void load();
  }, [load]);

  async function set(subject: { id: string; name: string }, optional: boolean, startWith?: "everyone" | "marked") {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const reply = await sendJson(url, "PUT", { subjectId: subject.id, optional, ...(startWith ? { startWith } : {}) });
    setBusy(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    setAsking(null);
    const added = (reply.data as { added: number }).added;
    setDone(
      optional
        ? `${subject.name} is optional now.${added ? ` ${added === 1 ? "1 pupil was" : `${added} pupils were`} ticked.` : ""}`
        : `Every pupil of ${classGroup.name} takes ${subject.name} again.`,
    );
    await load();
  }

  return (
    <div className="space-y-4">
      {error && <Alert variant="error">{error}</Alert>}
      <div aria-live="polite" className="empty:hidden">
        {done && <Alert variant="success">{done}</Alert>}
      </div>
      <p className="text-sm text-fg-muted">
        Every pupil takes a required subject. An optional one is taken only by the pupils chosen for it
        {data && data.arms.length > 1 ? ", and this applies to every arm of the class" : ""}.
      </p>
      {!data ? (
        !error && (
          <p className="text-sm text-fg-muted" aria-busy="true">
            Loading…
          </p>
        )
      ) : data.subjects.length === 0 ? (
        <p className="text-sm text-fg-muted">This class studies no subjects yet.</p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {data.subjects.map((s) =>
              s.byCategory ? (
                // Who studies it, and whether it is optional, is set per category (task 0162): this switch does not apply.
                <li key={s.id} className="py-2">
                  <p className="text-sm font-semibold text-fg">{s.name}</p>
                  <p className="text-xs text-fg-muted">
                    Set by category: change it under Subjects by category.
                    {s.chosen > 0 ? ` ${s.chosen === 1 ? "1 pupil" : `${s.chosen} pupils`} chosen.` : ""}
                  </p>
                </li>
              ) : (
                <li key={s.id} className="py-2">
                  <SwitchField
                    label={
                      <span>
                        {s.name}
                        <span className="sr-only"> is optional</span>
                      </span>
                    }
                    checked={s.optional || asking === s.id}
                    disabled={busy}
                    onChange={(e) => {
                      setDone(null);
                      if (!e.target.checked) {
                        if (asking === s.id) setAsking(null);
                        else void set(s, false);
                      } else setAsking(s.id);
                    }}
                  />
                  <p className="pl-14 text-xs text-fg-muted">
                    {s.optional ? `Optional · ${s.chosen === 1 ? "1 pupil chosen" : `${s.chosen} pupils chosen`}` : "Required"}
                  </p>
                  {asking === s.id && !s.optional && (
                    <div className="mt-2 ml-14 space-y-2 rounded-xl border border-line bg-surface-2 p-3">
                      <p className="text-sm text-fg">
                        Who takes {s.name} to start with? Pupils who already have marks in it are ticked either way.
                        {s.chosen > 0 ? ` The ${s.chosen} chosen before stay.` : ""}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" loading={busy} onClick={() => void set(s, true, "everyone")}>
                          Every pupil
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => void set(s, true, "marked")}>
                          Only pupils with marks
                        </Button>
                        <Button variant="ghost" disabled={busy} onClick={() => setAsking(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
          {data.subjects.some((s) => s.optional || s.byCategory) && data.arms.length > 0 && (
            <div>
              <p className="text-sm font-semibold text-fg">Choose the pupils on each class page</p>
              <ul className="flex flex-wrap gap-2 pt-1">
                {data.arms.map((a) => (
                  <li key={a.id}>
                    <Link
                      href={`/my-classes/${a.id}`}
                      prefetch={false}
                      className="inline-flex min-h-11 items-center rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {armLabel(a) || classGroup.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <div className="flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
