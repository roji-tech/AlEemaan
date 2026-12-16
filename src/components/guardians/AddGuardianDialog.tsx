"use client";

import { useEffect, useState, type FormEvent } from "react";
import { GENERIC_ERROR, getJson, problemFor, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/TextField";
import { GuardianDropdown } from "./GuardianDropdown";
import { childrenBody, type ChosenPupil, type GuardianMatch } from "./model";
import { PupilPicker } from "./PupilPicker";

// "Add guardian" on Users > Guardians (task 0185): who they are, then their children, sent together. As soon as a whole phone number or e-mail is written, a guardian already here with it is
// offered, so one person is not typed twice; choosing them adds the pupils to that guardian instead.

/// A phone or an address complete enough to look up.
const lookup = (phone: string, email: string): string | null => {
  if (/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.trim())) return email.trim();
  return phone.replace(/\D/g, "").length >= 10 ? phone.trim() : null;
};

const childrenNames = (m: GuardianMatch) => {
  const names = m.children.length > 0 ? `Guardian of ${m.children.join(", ")}` : "No child in your branches";
  return m.otherBranches > 0 ? `${names}, and ${m.otherBranches} more elsewhere` : names;
};

function Form({ onClose, onDone }: { onClose: () => void; onDone: (text: string) => void }) {
  const [person, setPerson] = useState({ name: "", phone: "", email: "" });
  const [existing, setExisting] = useState<GuardianMatch | null>(null);
  const [matches, setMatches] = useState<{ contact: string; found: GuardianMatch[] } | null>(null);
  const [chosen, setChosen] = useState<ChosenPupil[]>([]);
  const [problems, setProblems] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const contact = lookup(person.phone, person.email);

  useEffect(() => {
    if (!contact) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const reply = await getJson(`/api/v1/guardians/match?contact=${encodeURIComponent(contact)}`);
      // A failed look-up offers nothing: the server still reuses the same phone and name when the form is sent.
      if (!stale && reply.ok) setMatches({ contact, found: reply.data!.guardians as GuardianMatch[] });
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [contact]);

  const offered = !existing && contact && matches?.contact === contact ? matches.found : [];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!existing) {
      const missing = {
        name: person.name.trim().length < 2 ? "Write the guardian's name." : undefined,
        phone: !person.phone.trim() && !person.email.trim() ? "Give the guardian's phone number or e-mail address." : undefined,
      };
      setProblems(missing);
      if (missing.name || missing.phone) return;
    }
    if (chosen.length === 0) return setError("Find and add at least one pupil.");
    setBusy(true);
    const reply = existing
      ? await sendJson(`/api/v1/guardians/${existing.id}/children`, "POST", { children: childrenBody(chosen) })
      : await sendJson("/api/v1/guardians", "POST", {
          name: person.name.trim(),
          phone: person.phone.trim() || null,
          email: person.email.trim() || null,
          children: childrenBody(chosen),
        });
    setBusy(false);
    if (!reply.ok) {
      setProblems({ name: problemFor(reply, "name"), phone: problemFor(reply, "phone"), email: problemFor(reply, "email") });
      return setError(reply.message ?? GENERIC_ERROR);
    }
    const who = existing?.name ?? person.name.trim();
    const pupils = chosen.length === 1 ? chosen[0].name : `${chosen.length} pupils`;
    onDone(
      (reply.data as { reused?: boolean }).reused
        ? `${who} was already a guardian here: ${pupils} added to them.`
        : `${who} is now the guardian of ${pupils}.`,
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-6" aria-label="New guardian">
      <section aria-labelledby="new-guardian-person" className="space-y-3">
        <h3 id="new-guardian-person" className="text-sm font-semibold text-fg">
          1. The guardian
        </h3>
        {existing ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
            <div className="min-w-0">
              <p className="font-semibold wrap-break-word text-fg">{existing.name}</p>
              <p className="text-xs break-all text-fg-muted">{[existing.phone, existing.email].filter(Boolean).join(" · ")}</p>
              <p className="text-xs text-fg-muted">{childrenNames(existing)}</p>
            </div>
            <Button variant="ghost" onClick={() => setExisting(null)}>
              Not them
            </Button>
          </div>
        ) : (
          <>
            <GuardianDropdown onChoose={(g) => (setExisting(g), setProblems({}), setError(null))} />
            <p className="text-xs text-fg-muted">Or write a new guardian:</p>
            <TextField
              label="Name"
              value={person.name}
              onChange={(e) => setPerson({ ...person, name: e.target.value })}
              maxLength={100}
              autoComplete="off"
              error={problems.name}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Phone"
                inputMode="tel"
                value={person.phone}
                onChange={(e) => setPerson({ ...person, phone: e.target.value })}
                maxLength={40}
                autoComplete="off"
                error={problems.phone}
              />
              <TextField
                label="Email"
                inputMode="email"
                value={person.email}
                onChange={(e) => setPerson({ ...person, email: e.target.value })}
                maxLength={254}
                autoComplete="off"
                error={problems.email}
              />
            </div>
            <p className="text-xs text-fg-muted">A phone number or an email is enough.</p>
          </>
        )}
        <div role="status">
          {offered.length > 0 && (
            <div className="space-y-2 rounded-xl border border-line-strong p-3">
              <p className="text-sm font-semibold text-fg">Already a guardian here</p>
              <ul aria-label="Guardians already here" className="space-y-2">
                {offered.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-fg">{m.name}</p>
                      <p className="text-xs text-fg-muted">{childrenNames(m)}</p>
                    </div>
                    <Button variant="secondary" onClick={() => (setExisting(m), setProblems({}))} aria-label={`Use ${m.name}`}>
                      Use them
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="new-guardian-children" className="space-y-3">
        <h3 id="new-guardian-children" className="text-sm font-semibold text-fg">
          2. Their children
        </h3>
        <PupilPicker key={existing?.id ?? "new"} chosen={chosen} onChange={setChosen} guardianId={existing?.id} />
      </section>

      {error && <Alert variant="error">{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {existing ? "Add pupils" : "Add guardian"}
        </Button>
      </div>
    </form>
  );
}

export function AddGuardianDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (text: string) => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Add guardian" wide closeOnOutside={false}>
      {/* The dialog only draws its content while open, so the form starts empty each time. */}
      <Form onClose={onClose} onDone={onDone} />
    </Dialog>
  );
}
