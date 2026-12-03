"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/TextField";
import { useNotice } from "@/components/ui/Toaster";
import { sendJson } from "@/components/auth/postJson";

// "Add subjects" on a class page (task 0139): tick subjects the class does not study yet - the branch's own, and, where allowed, ones from the school's subject catalogue. Adding only; the
// API decides who may.
type Choice = { id: string; name: string };

function Group({
  title,
  hint,
  items,
  chosen,
  disabled,
  onToggle,
}: {
  title: string;
  hint?: string;
  items: Choice[];
  chosen: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (id: string, on: boolean) => void;
}) {
  if (items.length === 0) return null;
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-fg">{title}</legend>
      {hint && <p className="text-xs text-fg-muted">{hint}</p>}
      <div className="mt-1">
        {items.map((s) => (
          <CheckboxField
            key={s.id}
            label={s.name}
            checked={chosen.has(s.id)}
            onChange={(e) => onToggle(s.id, e.target.checked)}
            disabled={disabled}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function AddClassSubjects({
  armId,
  className,
  severalArms,
  branch,
  catalogue,
}: {
  armId: string;
  /// The class group's name: subjects belong to it, not to one arm.
  className: string;
  severalArms: boolean;
  branch: Choice[];
  catalogue: Choice[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useNotice();

  const close = () => {
    setOpen(false);
    setChosen(new Set());
    setSearch("");
    setError(null);
  };
  const toggle = (id: string, on: boolean) =>
    setChosen((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const wanted = search.trim().toLowerCase();
  const shown = (items: Choice[]) => (wanted ? items.filter((s) => s.name.toLowerCase().includes(wanted)) : items);

  async function add() {
    if (pending || chosen.size === 0) return;
    setPending(true);
    setError(null);
    const reply = await sendJson(`/api/v1/academics/arms/${armId}/subjects`, "POST", {
      subjectIds: branch.filter((s) => chosen.has(s.id)).map((s) => s.id),
      catalogIds: catalogue.filter((s) => chosen.has(s.id)).map((s) => s.id),
    });
    setPending(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    setNotice({ variant: "success", text: `${chosen.size} ${chosen.size === 1 ? "subject" : "subjects"} added to ${className}.` });
    close();
    router.refresh();
  }

  const nothing = branch.length === 0 && catalogue.length === 0;

  return (
    <>
      <div aria-live="polite" className="order-last w-full empty:hidden">
        {notice && <Alert variant={notice.variant}>{notice.text}</Alert>}
      </div>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Add subjects
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title={`Add subjects to ${className}`}
        description={
          severalArms ? `Subjects belong to the class: every arm of ${className} gets them.` : "Tick the subjects this class studies."
        }
      >
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}
          {nothing ? (
            <p className="text-sm text-fg-muted">
              There is no other subject to add. An administrator adds new subjects to the branch or to the school&apos;s catalogue.
            </p>
          ) : (
            <>
              {branch.length + catalogue.length > 8 && (
                <TextField label="Search subjects" value={search} onChange={(e) => setSearch(e.target.value)} />
              )}
              <div className="max-h-80 space-y-4 overflow-y-auto">
                <Group title="This branch's subjects" items={shown(branch)} chosen={chosen} disabled={pending} onToggle={toggle} />
                <Group
                  title="From the school's catalogue"
                  hint="Adding one also makes it a subject of this branch."
                  items={shown(catalogue)}
                  chosen={chosen}
                  disabled={pending}
                  onToggle={toggle}
                />
              </div>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button onClick={() => void add()} disabled={pending || chosen.size === 0}>
              {pending ? "Adding…" : chosen.size > 1 ? `Add ${chosen.size} subjects` : "Add"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
