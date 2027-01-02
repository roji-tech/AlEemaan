"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { Dialog } from "@/components/ui/Dialog";
import { getJson, sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import { DEFAULT_SCHOOL_DAYS, describeSchoolDays } from "@/lib/academics/school-days-rules";
import { DAYS_OF_WEEK, getDayName } from "@/lib/timetable/rules";

// The days of the week a branch holds classes, and a class's own days where they differ (task 0200). GET and PUT /api/v1/settings/school-days and PATCH
// /api/v1/academics/class-groups/[id] check who may do what.

/// The branch's school days as the server has them: null while they load, or when they could not be read (then `problem` says why). No branch, no request.
export function useSchoolDays(branchId: string | null) {
  const [loaded, setLoaded] = useState<{ branchId: string; days: number[] | null; problem: string | null } | null>(null);
  useEffect(() => {
    if (!branchId) return;
    let current = true;
    void getJson(`/api/v1/settings/school-days?branchId=${branchId}`).then((reply) => {
      if (!current) return;
      setLoaded(
        reply.ok
          ? { branchId, days: reply.data!.days as number[], problem: null }
          : { branchId, days: null, problem: say(reply, "Couldn't load the school days.") },
      );
    });
    return () => {
      current = false;
    };
  }, [branchId]);
  // Never another branch's answer while this one's is on its way.
  const mine = loaded?.branchId === branchId ? loaded : null;
  return {
    days: mine?.days ?? null,
    problem: mine?.problem ?? null,
    setDays: (days: number[]) => branchId && setLoaded({ branchId, days, problem: null }),
  };
}

export function SchoolDaysCard({
  branchId,
  branchName,
  canEdit,
  days,
  problem,
  onSaved,
}: {
  branchId: string;
  branchName: string;
  canEdit: boolean;
  days: number[] | null;
  problem: string | null;
  onSaved: (days: number[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      aria-labelledby="school-days-heading"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4"
    >
      <div className="min-w-0">
        <h2 id="school-days-heading" className="text-base font-semibold tracking-tight text-fg">
          School days
        </h2>
        <p className="mt-1 max-w-prose text-sm text-fg-muted">
          {problem ??
            (days === null
              ? "Loading the school days…"
              : `Classes are held ${describeSchoolDays(days)}. A class that differs can keep its own days, from its menu on the Classes tab.`)}
        </p>
      </div>
      {canEdit && days !== null && (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Change school days
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="School days"
        description={`The days of the week ${branchName} holds classes. The overview asks for registers on these days, the timetable shows them, and a break announcement says classes resume on the next one.`}
      >
        {open && days !== null && (
          <SchoolDaysForm
            key={branchId}
            branchId={branchId}
            days={days}
            onClose={() => setOpen(false)}
            onSaved={(saved) => {
              onSaved(saved);
              setOpen(false);
            }}
          />
        )}
      </Dialog>
    </section>
  );
}

function SchoolDaysForm({
  branchId,
  days,
  onClose,
  onSaved,
}: {
  branchId: string;
  days: number[];
  onClose: () => void;
  onSaved: (days: number[]) => void;
}) {
  const [chosen, setChosen] = useState(days);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || chosen.length === 0) return;
    setPending(true);
    setFailure(null);
    const reply = await sendJson("/api/v1/settings/school-days", "PUT", { branchId, days: chosen });
    setPending(false);
    if (reply.ok) onSaved(reply.data!.days as number[]);
    else setFailure(say(reply, "Couldn't save the school days."));
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <DayBoxes chosen={chosen} onChange={setChosen} disabled={pending} />
      {failure && <Alert variant="error">{failure}</Alert>}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending} disabled={chosen.length === 0}>
          {pending ? "Saving…" : "Save days"}
        </Button>
      </div>
    </form>
  );
}

function DayBoxes({ chosen, onChange, disabled }: { chosen: number[]; onChange: (days: number[]) => void; disabled: boolean }) {
  return (
    <>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold tracking-wide text-fg-2 uppercase">Days with classes</legend>
        <div className="grid grid-cols-2 gap-x-4">
          {DAYS_OF_WEEK.map((day) => (
            <CheckboxField
              key={day}
              label={getDayName(day)}
              checked={chosen.includes(day)}
              onChange={(e) => onChange(e.target.checked ? [...chosen, day].sort() : chosen.filter((d) => d !== day))}
              disabled={disabled}
            />
          ))}
        </div>
      </fieldset>
      {chosen.length === 0 && <p className="text-sm text-fg-muted">Choose at least one day.</p>}
    </>
  );
}

export type ClassDaysTarget = { id: string; name: string; schoolDays: number[] };

/// A class's days: the branch's, or its own (a weekend class beside weekday ones).
export function ClassSchoolDaysDialog({
  target,
  branchDays,
  onClose,
  onSaved,
}: {
  target: ClassDaysTarget | null;
  branchDays: number[] | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      title={target ? `School days of ${target.name}` : "School days"}
      description="The days this class is held. Its register is asked for on these days, and its timetable shows them."
    >
      {target && <ClassDaysForm key={target.id} target={target} branchDays={branchDays} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function ClassDaysForm({
  target,
  branchDays,
  onClose,
  onSaved,
}: {
  target: ClassDaysTarget;
  branchDays: number[] | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const name = useId();
  const [own, setOwn] = useState(target.schoolDays.length > 0);
  const [chosen, setChosen] = useState<number[]>(
    target.schoolDays.length > 0 ? target.schoolDays : (branchDays ?? [...DEFAULT_SCHOOL_DAYS]),
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const incomplete = own && chosen.length === 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || incomplete) return;
    setPending(true);
    setFailure(null);
    const reply = await sendJson(`/api/v1/academics/class-groups/${target.id}`, "PATCH", { schoolDays: own ? chosen : [] });
    setPending(false);
    if (reply.ok) await onSaved(`School days of ${target.name} saved.`);
    else setFailure(say(reply, "Couldn't save the school days."));
  }

  const choice = (value: boolean, label: string) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-fg">
      <input
        type="radio"
        name={name}
        checked={own === value}
        onChange={() => setOwn(value)}
        disabled={pending}
        className="h-4 w-4 accent-brand"
      />
      {label}
    </label>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <fieldset>
        <legend className="sr-only">Which days</legend>
        {choice(false, branchDays ? `Same as the branch (${describeSchoolDays(branchDays)})` : "Same as the branch")}
        {choice(true, "Its own days")}
      </fieldset>
      {own && <DayBoxes chosen={chosen} onChange={setChosen} disabled={pending} />}
      {failure && <Alert variant="error">{failure}</Alert>}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending} disabled={incomplete}>
          {pending ? "Saving…" : "Save days"}
        </Button>
      </div>
    </form>
  );
}
