"use client";

import { useState, type FormEvent } from "react";
import { GENERIC_ERROR, NETWORK_ERROR, problemFor, sendJson, type Reply } from "@/components/auth/postJson";
import { PhotoEditor } from "@/components/photos/PhotoEditor";
import { Alert } from "@/components/ui/Alert";
import { ArabicTextField } from "@/components/ui/ArabicTextField";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SegmentedField } from "@/components/ui/SegmentedField";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toaster";

// The window a pupil's personal details are corrected in (task 0142), by their class teacher or an administrator: opened from the Students list and from the pupil's file. At the top, who
// is being edited (and their photograph, task 0144); then the name and the facts about them; Save stays in view while the window scrolls. Only what changed is sent, and closing with
// unsaved changes asks first. Presentation only: the API decides who may.

export type PupilDetails = {
  firstName: string;
  middleName: string;
  lastName: string;
  arabicText: string;
  gender: string;
  dateOfBirth: string;
  residence: string;
};

export type EditedPupil = {
  id: string;
  name: string;
  initials: string;
  admissionNo: string;
  className: string | null;
  /// The photograph's address, or null.
  photo: string | null;
  saved: PupilDetails;
};

const GROUP = "text-xs font-semibold tracking-wide text-fg-muted uppercase";

export function PupilDetailsDialog({
  open,
  pupil,
  today,
  photos,
  onClose,
  onSaved,
  onPhotoChanged,
}: {
  open: boolean;
  pupil: EditedPupil;
  /// "YYYY-MM-DD": no birthday after today.
  today: string;
  /// Whether this deployment can store photographs.
  photos: boolean;
  onClose: () => void;
  onSaved: () => void;
  onPhotoChanged?: () => void;
}) {
  const { notify } = useToast();
  const [form, setForm] = useState<PupilDetails>(pupil.saved);
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // A fresh form each time the window opens, filled with what is saved now.
  const [shownFor, setShownFor] = useState<string | null>(null);
  const opened = open ? pupil.id : null;
  if (opened !== shownFor) {
    setShownFor(opened);
    if (opened) {
      setForm(pupil.saved);
      setReply(null);
      setLeaving(false);
    }
  }

  const changed = (Object.keys(form) as (keyof PupilDetails)[]).filter((k) => form[k].trim() !== pupil.saved[k].trim());
  const set = (key: keyof PupilDetails) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setReply(null);
    setLeaving(false);
  };
  const close = () => (changed.length > 0 && !leaving && !busy ? setLeaving(true) : onClose());

  async function save(allowDuplicate: boolean) {
    if (busy) return;
    if (changed.length === 0) return onClose();
    setBusy(true);
    setReply(null);
    // An emptied optional box clears the field.
    const body: Record<string, unknown> = Object.fromEntries(
      changed.map((k) => [k, form[k].trim() === "" && k !== "firstName" && k !== "lastName" ? null : form[k].trim()]),
    );
    if (allowDuplicate) body.allowDuplicate = true;
    const answer = await sendJson(`/api/v1/students/${encodeURIComponent(pupil.id)}/details`, "PATCH", body);
    setBusy(false);
    if (!answer.ok) return setReply(answer);
    onClose();
    notify({ variant: "success", text: "Details saved." });
    onSaved();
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
    <Dialog open={open} onClose={close} confirmClose title={`Edit ${pupil.name}`}>
      <div className="space-y-5">
        <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface-2 p-4">
          {photos ? (
            <PhotoEditor
              name={pupil.name}
              initials={pupil.initials}
              photo={pupil.photo}
              endpoint={`/api/v1/students/${pupil.id}/photo`}
              size="lg"
              onChanged={onPhotoChanged}
            />
          ) : (
            <Avatar initials={pupil.initials} src={pupil.photo} size="lg" />
          )}
          <div className="min-w-0">
            <p className="font-semibold wrap-break-word text-fg">{pupil.className ?? "No class yet"}</p>
            <p className="text-sm wrap-break-word text-fg-2">{pupil.admissionNo}</p>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              An administrator changes the admission number, class, guardians and standing.
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-5" noValidate>
          {message && <Alert variant={namesake ? "warning" : "error"}>{message}</Alert>}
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

          {/* Stays at the foot of the window while the form scrolls under it. */}
          <div className="sticky bottom-0 -mx-5 -mb-5 border-t border-line bg-surface px-5 py-3 sm:-mx-6 sm:-mb-6 sm:px-6">
            {leaving ? (
              <div role="alert" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-semibold text-fg">Discard your changes?</p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setLeaving(false)}>
                    Keep editing
                  </Button>
                  <Button variant="danger" onClick={onClose}>
                    Discard
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <p className="mr-auto text-sm text-fg-muted" aria-live="polite">
                  {changed.length === 0 ? "No changes yet" : changed.length === 1 ? "1 change" : `${changed.length} changes`}
                </p>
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
          </div>
        </form>
      </div>
    </Dialog>
  );
}
