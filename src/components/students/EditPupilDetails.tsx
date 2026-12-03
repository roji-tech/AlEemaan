"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { GENERIC_ERROR, NETWORK_ERROR, problemFor, sendJson, type Reply } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { ArabicTextField } from "@/components/ui/ArabicTextField";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toaster";

// "Edit details" on a pupil's file (task 0142). Only what changed is sent. Closing with unsaved changes asks first. Presentation only: the API decides who may.

export type PupilDetails = {
  firstName: string;
  middleName: string;
  lastName: string;
  arabicText: string;
  gender: string;
  dateOfBirth: string;
  residence: string;
};

export function EditPupilDetails({
  studentId,
  name,
  saved,
  today,
  startOpen = false,
  className,
}: {
  studentId: string;
  name: string;
  saved: PupilDetails;
  /// "YYYY-MM-DD": no birthday after today.
  today: string;
  startOpen?: boolean;
  className: string;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [open, setOpen] = useState(startOpen);
  const [form, setForm] = useState<PupilDetails>(saved);
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const changed = (Object.keys(form) as (keyof PupilDetails)[]).filter((k) => form[k].trim() !== saved[k].trim());
  const set = (key: keyof PupilDetails) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setReply(null);
    setLeaving(false);
  };
  const start = () => {
    setForm(saved);
    setReply(null);
    setLeaving(false);
    setOpen(true);
  };
  const close = () => (changed.length > 0 && !leaving && !busy ? setLeaving(true) : setOpen(false));

  async function save(allowDuplicate: boolean) {
    if (busy) return;
    if (changed.length === 0) return setOpen(false);
    setBusy(true);
    setReply(null);
    // An emptied optional box clears the field.
    const body: Record<string, unknown> = Object.fromEntries(
      changed.map((k) => [k, form[k].trim() === "" && k !== "firstName" && k !== "lastName" ? null : form[k].trim()]),
    );
    if (allowDuplicate) body.allowDuplicate = true;
    const answer = await sendJson(`/api/v1/students/${encodeURIComponent(studentId)}/details`, "PATCH", body);
    setBusy(false);
    if (!answer.ok) return setReply(answer);
    setOpen(false);
    notify({ variant: "success", text: "Details saved." });
    router.refresh();
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save(false);
  };
  const problem = (field: keyof PupilDetails) => (reply ? problemFor(reply, field) : undefined);
  const namesake = reply?.code === "POSSIBLE_DUPLICATE";
  const message = reply
    ? reply.code === "NETWORK"
      ? NETWORK_ERROR
      : reply.details?.some((d) => d.path.startsWith("body."))
        ? "Check the marked fields."
        : (reply.message ?? GENERIC_ERROR)
    : null;

  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={start}>
        Edit details
      </button>
      <Dialog
        open={open}
        onClose={close}
        confirmClose
        title={`Edit ${name}`}
        description="Admission number, class, guardians and standing are changed by an administrator."
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          {message && <Alert variant={namesake ? "warning" : "error"}>{message}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="First name"
              name="firstName"
              value={form.firstName}
              onChange={(e) => set("firstName")(e.target.value)}
              error={problem("firstName")}
              maxLength={60}
              autoComplete="off"
              required
            />
            <TextField
              label="Last name"
              name="lastName"
              value={form.lastName}
              onChange={(e) => set("lastName")(e.target.value)}
              error={problem("lastName")}
              maxLength={60}
              autoComplete="off"
              required
            />
            <TextField
              label="Middle name (optional)"
              name="middleName"
              value={form.middleName}
              onChange={(e) => set("middleName")(e.target.value)}
              error={problem("middleName")}
              maxLength={60}
              autoComplete="off"
            />
            <ArabicTextField value={form.arabicText} onChange={set("arabicText")} error={problem("arabicText")} />
            <SelectField
              label="Gender"
              name="gender"
              value={form.gender}
              onChange={(e) => set("gender")(e.target.value)}
              error={problem("gender")}
              options={[
                { value: "MALE", label: "Male" },
                { value: "FEMALE", label: "Female" },
              ]}
            />
            <TextField
              label="Date of birth (optional)"
              name="dateOfBirth"
              type="date"
              max={today}
              value={form.dateOfBirth}
              onChange={(e) => set("dateOfBirth")(e.target.value)}
              error={problem("dateOfBirth")}
            />
            <SelectField
              label="Day or boarding"
              name="residence"
              value={form.residence}
              onChange={(e) => set("residence")(e.target.value)}
              error={problem("residence")}
              options={[
                { value: "", label: "Not set" },
                { value: "DAY", label: "Day" },
                { value: "BOARDING", label: "Boarding" },
              ]}
            />
          </div>
          {leaving ? (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-xl border border-warn-line bg-surface-2 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="text-sm font-semibold text-fg">Discard your changes?</p>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setLeaving(false)}>
                  Keep editing
                </Button>
                <Button variant="danger" onClick={() => setOpen(false)}>
                  Discard
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={close} disabled={busy}>
                Cancel
              </Button>
              {namesake && (
                <Button variant="secondary" onClick={() => void save(true)} loading={busy}>
                  Save anyway
                </Button>
              )}
              <Button type="submit" loading={busy && !namesake} disabled={changed.length === 0}>
                Save changes
              </Button>
            </div>
          )}
        </form>
      </Dialog>
    </>
  );
}
