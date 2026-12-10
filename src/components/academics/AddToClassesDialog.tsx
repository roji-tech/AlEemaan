"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { Dialog } from "@/components/ui/Dialog";
import { sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";

// Puts one subject on several classes from the Subjects tab (task 0179). It only ADDS: a class that already studies the subject is shown ticked and cannot be changed here, because taking a
// subject off a class changes mark sheets and cards and belongs on the Classes tab. Administrators only (the API decides).
export type AddTarget = { id: string; name: string };
type ClassChoice = { id: string; name: string; subjectIds: string[] };

export function AddToClassesDialog({
  target,
  classes,
  onClose,
  onAdded,
}: {
  target: AddTarget | null;
  classes: readonly ClassChoice[];
  onClose: () => void;
  onAdded: (text: string) => void;
}) {
  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      title="Add to classes"
      description={target ? `Which classes study ${target.name}?` : undefined}
    >
      {target && <Body key={target.id} target={target} classes={classes} onClose={onClose} onAdded={onAdded} />}
    </Dialog>
  );
}

function Body({
  target,
  classes,
  onClose,
  onAdded,
}: {
  target: AddTarget;
  classes: readonly ClassChoice[];
  onClose: () => void;
  onAdded: (text: string) => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const open = classes.filter((c) => !c.subjectIds.includes(target.id));
  const all = open.length > 0 && picked.size === open.length;

  const toggle = (id: string, on: boolean) =>
    setPicked((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || picked.size === 0) return;
    setPending(true);
    setError(null);
    const reply = await sendJson(`/api/v1/academics/subjects/${target.id}/classes`, "POST", { classGroupIds: [...picked] });
    setPending(false);
    if (!reply.ok) return setError(say(reply, "That didn't work."));
    const n = picked.size;
    onAdded(`${target.name} added to ${n} ${n === 1 ? "class" : "classes"}.`);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert variant="error">{error}</Alert>}
      {classes.length === 0 ? (
        <p className="text-sm text-fg-muted">There are no classes yet. Make one on the Classes tab first.</p>
      ) : open.length === 0 ? (
        <p className="text-sm text-fg-muted">Every class already studies it.</p>
      ) : (
        <CheckboxField
          label="Select all"
          checked={all}
          onChange={(e) => setPicked(new Set(e.target.checked ? open.map((c) => c.id) : []))}
          disabled={pending}
        />
      )}
      {classes.length > 0 && (
        <ul aria-label="Classes" className="max-h-[45vh] divide-y divide-line overflow-y-auto border-y border-line">
          {classes.map((c) => {
            const has = c.subjectIds.includes(target.id);
            return (
              <li key={c.id}>
                <CheckboxField
                  label={has ? `${c.name} (already studies it)` : c.name}
                  checked={has || picked.has(c.id)}
                  disabled={has || pending}
                  onChange={(e) => toggle(c.id, e.target.checked)}
                />
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending} disabled={picked.size === 0}>
          {picked.size === 0 ? "Add" : `Add to ${picked.size} ${picked.size === 1 ? "class" : "classes"}`}
        </Button>
      </div>
    </form>
  );
}
