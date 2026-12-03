"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { XIcon } from "@/components/ui/icons";
import { getJson, sendJson } from "@/components/auth/postJson";
import type { Teachers, TeacherRow } from "@/lib/academics/class-subjects";

// "Subject teachers" as a window (task 0139), from the Classes tab (every subject of one arm) and from the Subjects tab (every class that studies one subject): who teaches what, assigned
// or removed right there. Administrators only (the APIs decide).
export type TeacherTarget = { kind: "arm" | "subject"; id: string; label: string };

export function SubjectTeachersDialog({ target, onClose }: { target: TeacherTarget | null; onClose: () => void }) {
  return (
    <Dialog open={target !== null} onClose={onClose} wide title="Subject teachers" description={target?.label}>
      {target && <Body key={target.id} target={target} onClose={onClose} />}
    </Dialog>
  );
}

const keyOf = (row: TeacherRow) => `${row.armId}|${row.subjectId}`;

function Body({ target, onClose }: { target: TeacherTarget; onClose: () => void }) {
  const [data, setData] = useState<Teachers | null>(null);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    const reply = await getJson(`/api/v1/academics/${target.kind === "arm" ? "arms" : "subjects"}/${target.id}/teachers`);
    if (!reply.ok) return setError(reply.message ?? "Couldn't load the teachers.");
    setData(reply.data as unknown as Teachers);
  }, [target]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading when the window opens is exactly what this effect is for
    void load();
  }, [load]);

  async function run(call: () => ReturnType<typeof sendJson>, row: TeacherRow) {
    if (pending) return;
    setPending(true);
    setError(null);
    const reply = await call();
    if (!reply.ok) setError(reply.message ?? "That didn't work.");
    else {
      setPicks((was) => ({ ...was, [keyOf(row)]: "" }));
      await load();
    }
    setPending(false);
  }

  /// "Mathematics in JSS 1", whichever of the two the window is already about.
  const naming = (row: TeacherRow) => (target.kind === "arm" ? `${row.title} in ${target.label}` : `${target.label} in ${row.title}`);

  return (
    <div className="space-y-4">
      {error && <Alert variant="error">{error}</Alert>}
      {!data ? (
        !error && (
          <p className="text-sm text-fg-muted" aria-busy="true">
            Loading…
          </p>
        )
      ) : data.rows.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {target.kind === "arm"
            ? "This class studies no subjects yet. Close this and set them with the class's Subjects action first."
            : "No class studies this subject yet. Add it to a class on the Classes tab first."}
        </p>
      ) : data.staff.length === 0 ? (
        <p className="text-sm text-fg-muted">This branch has no staff record to assign. Add staff on the Staff tab first.</p>
      ) : (
        <ul className="divide-y divide-line">
          {data.rows.map((row) => {
            const key = keyOf(row);
            const free = data.staff.filter((p) => !row.teachers.some((t) => t.staffId === p.id));
            return (
              <li key={key} className="space-y-2 py-3">
                <p className="font-semibold text-fg">{row.title}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {row.teachers.length === 0 && <span className="text-sm text-fg-muted">No subject teacher yet</span>}
                  {row.teachers.map((t) => (
                    <span key={t.assignmentId} className="inline-flex items-center gap-1 rounded-full bg-surface-2 pl-3 text-sm text-fg">
                      {t.name}
                      <button
                        type="button"
                        disabled={pending}
                        aria-label={`Remove ${t.name} from ${naming(row)}`}
                        onClick={() => void run(() => sendJson(`/api/v1/staff/${t.staffId}/assignments/${t.assignmentId}`, "DELETE"), row)}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
                      >
                        <XIcon aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </span>
                  ))}
                </div>
                {free.length > 0 && (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-56 flex-1">
                      <SelectField
                        label={`Teacher for ${row.title}`}
                        value={picks[key] ?? ""}
                        onChange={(e) => setPicks((was) => ({ ...was, [key]: e.target.value }))}
                        disabled={pending}
                        options={[
                          { value: "", label: "Choose…" },
                          ...free.map((p) => ({ value: p.id, label: p.signsIn ? p.name : `${p.name} (no sign-in yet)` })),
                        ]}
                      />
                    </div>
                    <Button
                      variant="secondary"
                      disabled={pending || !picks[key]}
                      aria-label={`Assign the teacher of ${naming(row)}`}
                      onClick={() =>
                        void run(
                          () =>
                            sendJson(`/api/v1/staff/${picks[key]}/assignments`, "POST", {
                              subjectId: row.subjectId,
                              classArmId: row.armId,
                            }),
                          row,
                        )
                      }
                    >
                      Assign
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
