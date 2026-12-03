"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { GENERIC_ERROR, NETWORK_ERROR, problemFor, sendJson, type Reply } from "@/components/auth/postJson";
import { PhotoPickField } from "@/components/photos/PhotoPickField";
import { Alert } from "@/components/ui/Alert";
import { ArabicTextField } from "@/components/ui/ArabicTextField";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SegmentedField } from "@/components/ui/SegmentedField";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toaster";
import { uploadPhoto } from "@/lib/photos/client";

// "Add pupil" for a class teacher (task 0149), from the class page and the Students list: the details they may also correct, into their own class. The admission number is made for them and
// guardians are an administrator's. Presentation only: the API decides who may add and to which class.

/// A class the person may add to; `photos`: they may give the new pupil a photograph there.
export type AddableClass = { armId: string; label: string; photos: boolean };

const EMPTY = { firstName: "", middleName: "", lastName: "", arabicText: "", gender: "", dateOfBirth: "", residence: "" };
const GROUP = "text-xs font-semibold tracking-wide text-fg-muted uppercase";
const initialsOf = (first: string, last: string) => `${Array.from(first.trim())[0] ?? ""}${Array.from(last.trim())[0] ?? ""}`.toUpperCase();

export function AddPupil({
  classes,
  today,
  onAdded,
  className,
  label = "Add pupil",
}: {
  classes: AddableClass[];
  /// "YYYY-MM-DD": no birthday after today.
  today: string;
  /// Called after a pupil is added; without it the page is read again.
  onAdded?: () => void;
  className?: string;
  label?: string;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [armId, setArmId] = useState("");
  const [form, setForm] = useState(EMPTY);
  const [picture, setPicture] = useState<Blob | null>(null);
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  if (classes.length === 0) return null;
  const chosen = classes.find((c) => c.armId === armId) ?? (classes.length === 1 ? classes[0] : null);

  const start = () => {
    setArmId("");
    setForm(EMPTY);
    setPicture(null);
    setReply(null);
    setLeaving(false);
    setOpen(true);
  };
  const typed = Object.values(form).some((v) => v.trim() !== "") || picture !== null;
  const close = () => {
    if (busy) return;
    if (typed && !leaving) return setLeaving(true);
    setOpen(false);
  };
  const set = (key: keyof typeof EMPTY) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setReply(null);
    setLeaving(false);
  };

  async function add(allowDuplicate: boolean) {
    if (busy || !chosen) return;
    setBusy(true);
    setReply(null);
    const answer = await sendJson(`/api/v1/academics/arms/${encodeURIComponent(chosen.armId)}/pupils`, "POST", {
      firstName: form.firstName.trim(),
      middleName: form.middleName.trim() || null,
      lastName: form.lastName.trim(),
      arabicText: form.arabicText.trim(),
      gender: form.gender,
      dateOfBirth: form.dateOfBirth || null,
      residence: form.residence || null,
      ...(allowDuplicate ? { allowDuplicate: true } : {}),
    });
    if (!answer.ok) {
      setBusy(false);
      return setReply(answer);
    }
    const made = answer.data as { id: string; admissionNo: string };
    const photo = picture && chosen.photos ? await uploadPhoto(`/api/v1/students/${made.id}/photo`, picture) : null;
    setBusy(false);
    setOpen(false);
    notify({
      variant: "success",
      text: `${form.firstName.trim()} ${form.lastName.trim()} added to ${chosen.label}. Admission number ${made.admissionNo}.${photo && !photo.ok ? ` The photo was not saved (${photo.message}) Add it from the pupil's page.` : ""}`,
    });
    if (onAdded) onAdded();
    else router.refresh();
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void add(false);
  };
  const problem = (field: keyof typeof EMPTY) => (reply ? problemFor(reply, field) : undefined);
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
      {className ? (
        <button type="button" className={className} aria-haspopup="dialog" onClick={start}>
          {label}
        </button>
      ) : (
        <Button aria-haspopup="dialog" onClick={start}>
          {label}
        </Button>
      )}
      <Dialog
        open={open}
        onClose={close}
        confirmClose
        title="Add pupil"
        description={classes.length === 1 ? `A new pupil of ${classes[0].label}.` : "A new pupil of one of your classes."}
      >
        {open && (
          <form onSubmit={submit} className="space-y-5" noValidate>
            {message && <Alert variant={namesake ? "warning" : "error"}>{message}</Alert>}
            {classes.length > 1 && (
              <SelectField
                label="Class"
                value={armId}
                onChange={(e) => {
                  setArmId(e.target.value);
                  setReply(null);
                }}
                options={[{ value: "", label: "Choose…" }, ...classes.map((c) => ({ value: c.armId, label: c.label }))]}
              />
            )}
            <fieldset className="min-w-0 space-y-3">
              <legend className={GROUP}>Name</legend>
              <div className="grid gap-4 pt-3 sm:grid-cols-2">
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
              </div>
            </fieldset>
            <fieldset className="min-w-0">
              <legend className={GROUP}>About</legend>
              <div className="grid gap-4 pt-3 sm:grid-cols-2">
                <SegmentedField
                  label="Gender"
                  name="gender"
                  value={form.gender}
                  onChange={set("gender")}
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
                <div className="sm:col-span-2">
                  <SegmentedField
                    label="Day or boarding"
                    name="residence"
                    value={form.residence}
                    onChange={set("residence")}
                    error={problem("residence")}
                    options={[
                      { value: "", label: "Not set" },
                      { value: "DAY", label: "Day" },
                      { value: "BOARDING", label: "Boarding" },
                    ]}
                  />
                </div>
              </div>
            </fieldset>
            {chosen?.photos && (
              <PhotoPickField initials={initialsOf(form.firstName, form.lastName)} value={picture} onChange={setPicture} />
            )}
            <p className="text-xs leading-relaxed text-fg-muted">
              The admission number is given automatically. An administrator adds the guardians.
            </p>

            {/* Stays at the foot of the window while the form scrolls under it. */}
            <div className="sticky bottom-0 -mx-5 -mb-5 border-t border-line bg-surface px-5 py-3 sm:-mx-6 sm:-mb-6 sm:px-6">
              {leaving ? (
                <div role="alert" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm font-semibold text-fg">Discard what you typed?</p>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => setLeaving(false)}>
                      Keep editing
                    </Button>
                    <Button variant="danger" onClick={() => setOpen(false)}>
                      Discard
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button variant="ghost" onClick={close} disabled={busy}>
                    Cancel
                  </Button>
                  {namesake && (
                    <Button variant="secondary" onClick={() => void add(true)} loading={busy}>
                      Add anyway
                    </Button>
                  )}
                  <Button type="submit" loading={busy && !namesake} disabled={!chosen}>
                    Add pupil
                  </Button>
                </div>
              )}
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}
