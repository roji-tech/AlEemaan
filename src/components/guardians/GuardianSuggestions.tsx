"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { GENERIC_ERROR, getJson, problemFor, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { Dialog } from "@/components/ui/Dialog";
import { TextAreaField } from "@/components/ui/TextAreaField";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toaster";
import { MAX_CHILDREN_AT_ONCE, dayText, relationshipLabel, type Relationship } from "./model";
import { RelationshipField } from "./RelationshipField";
import { NOTE_MAX, SEARCH_MIN_LETTERS, STATUS_LABELS, type SuggestionView } from "@/lib/guardians/suggestion-rules";

// A class teacher suggests a guardian for pupils of their class (task 0194): the guardian (one already here, found by name, or a new one), then the pupils, each with how the guardian is
// related to them. Nothing is linked until an administrator approves; the teacher sees where each suggestion stands below. Presentation only: the API decides who may and checks every pupil.

export type RosterPupil = { id: string; name: string; admissionNo: string };
type Hint = { id: string; name: string; phoneHint: string | null };
type Pick = { relationship: "" | Relationship; note: string };

const TONES: Record<SuggestionView["status"], string> = {
  PENDING: "border-warn-line bg-warn-bg text-warn-fg",
  APPROVED: "border-ok-line bg-ok-bg text-ok-fg",
  DECLINED: "border-danger-line bg-danger-bg text-danger-fg",
  WITHDRAWN: "border-line bg-surface-2 text-fg-muted",
};

const words = (text: string) => text.trim().toLowerCase().split(/\s+/).filter(Boolean);

function Form({
  branchId,
  roster,
  onClose,
  onSent,
}: {
  branchId: string;
  roster: RosterPupil[];
  onClose: () => void;
  onSent: (text: string) => void;
}) {
  const [q, setQ] = useState("");
  const asked = q.trim();
  // The answer is kept with the words it answers, so an older one is never shown under newer words.
  const [answer, setAnswer] = useState<{ q: string; guardians: Hint[]; error: string | null } | null>(null);
  const [existing, setExisting] = useState<Hint | null>(null);
  const [person, setPerson] = useState({ name: "", phone: "", email: "" });
  const [picked, setPicked] = useState<Record<string, Pick>>({});
  const [common, setCommon] = useState<Pick>({ relationship: "", note: "" });
  const [filter, setFilter] = useState("");
  const [note, setNote] = useState("");
  const [problems, setProblems] = useState<Record<string, string | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const searchId = useId();

  useEffect(() => {
    if (asked.replace(/\s/g, "").length < SEARCH_MIN_LETTERS) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const reply = await getJson(
        `/api/v1/guardian-suggestions/guardians?branchId=${encodeURIComponent(branchId)}&q=${encodeURIComponent(asked)}`,
      );
      if (stale) return;
      setAnswer(
        reply.ok
          ? { q: asked, guardians: reply.data!.guardians as Hint[], error: null }
          : { q: asked, guardians: [], error: reply.message ?? GENERIC_ERROR },
      );
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked, branchId]);

  const found = asked.replace(/\s/g, "").length >= SEARCH_MIN_LETTERS && answer?.q === asked ? answer : null;
  const chosenIds = roster.filter((p) => picked[p.id]).map((p) => p.id);
  const shown = roster.filter((p) => {
    const w = words(filter);
    const hay = `${p.name} ${p.admissionNo}`.toLowerCase();
    return w.every((word) => hay.includes(word));
  });
  const addable = shown.filter((p) => !picked[p.id]).slice(0, MAX_CHILDREN_AT_ONCE - chosenIds.length);
  const full = chosenIds.length >= MAX_CHILDREN_AT_ONCE;

  const toggle = (id: string, on: boolean) =>
    setPicked((now) => {
      const next = { ...now };
      if (on) next[id] = { ...common };
      else delete next[id];
      return next;
    });
  const addAll = () => setPicked((now) => ({ ...now, ...Object.fromEntries(addable.map((p) => [p.id, { ...common }])) }));
  const setAll = (relationship: "" | Relationship, noteText: string) => {
    setCommon({ relationship, note: noteText });
    setPicked((now) => Object.fromEntries(Object.keys(now).map((id) => [id, { relationship, note: noteText }])));
  };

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
    if (chosenIds.length === 0) return setError("Choose at least one pupil.");
    setBusy(true);
    const reply = await sendJson("/api/v1/guardian-suggestions", "POST", {
      ...(existing
        ? { guardianId: existing.id }
        : { name: person.name.trim(), phone: person.phone.trim() || null, email: person.email.trim() || null }),
      ...(note.trim() ? { note: note.trim() } : {}),
      pupils: chosenIds.map((id) => {
        const p = picked[id];
        return {
          studentId: id,
          ...(p.relationship ? { relationship: p.relationship } : {}),
          ...(p.relationship === "OTHER" && p.note.trim() ? { relationshipNote: p.note.trim() } : {}),
        };
      }),
    });
    setBusy(false);
    if (!reply.ok) {
      setProblems({ name: problemFor(reply, "name"), phone: problemFor(reply, "phone"), email: problemFor(reply, "email") });
      return setError(reply.message ?? GENERIC_ERROR);
    }
    const who = existing?.name ?? person.name.trim();
    onSent(`Sent to the administrators: ${who} for ${chosenIds.length === 1 ? "1 pupil" : `${chosenIds.length} pupils`}.`);
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-6" aria-label="Suggest a guardian">
      <p className="text-sm text-fg-muted">
        An administrator checks your suggestion before anyone is linked to a pupil. You can take it back while it is waiting.
      </p>
      <section aria-labelledby={`${searchId}-guardian`} className="space-y-3">
        <h3 id={`${searchId}-guardian`} className="text-sm font-semibold text-fg">
          1. The guardian
        </h3>
        {existing ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
            <div className="min-w-0">
              <p className="font-semibold wrap-break-word text-fg">{existing.name}</p>
              <p className="text-xs text-fg-muted">{existing.phoneHint ? `Phone ${existing.phoneHint}` : "Already a guardian here"}</p>
            </div>
            <Button variant="ghost" onClick={() => setExisting(null)}>
              Not them
            </Button>
          </div>
        ) : (
          <>
            <TextField
              label="Find a guardian already here"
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
              hint={`Type at least ${SEARCH_MIN_LETTERS} letters of their name. You see their name and the last 4 digits of their phone.`}
            />
            <p className="sr-only" role="status">
              {found && !found.error ? `${found.guardians.length} ${found.guardians.length === 1 ? "guardian" : "guardians"} found` : ""}
            </p>
            {found?.error && <p className="text-sm text-danger-fg">{found.error}</p>}
            {found && !found.error && found.guardians.length === 0 && (
              <p className="text-sm text-fg-muted">No guardian here has that name.</p>
            )}
            {found && found.guardians.length > 0 && (
              <ul aria-label="Guardians found" className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {found.guardians.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      onClick={() => (setExisting(g), setProblems({}), setError(null))}
                      className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="text-sm font-semibold wrap-break-word text-fg">{g.name}</span>
                      <span className="text-xs text-fg-muted">{g.phoneHint ?? "No phone"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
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
      </section>

      <section aria-labelledby={`${searchId}-pupils`} className="space-y-3">
        <h3 id={`${searchId}-pupils`} className="text-sm font-semibold text-fg">
          2. Their children in your class
        </h3>
        <TextField
          label="Find a pupil"
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          maxLength={100}
          autoComplete="off"
          data-no-initial-focus
          hint={`Choose up to ${MAX_CHILDREN_AT_ONCE} pupils: every brother and sister of this guardian in your class.`}
        />
        {roster.length === 0 && <p className="text-sm text-fg-muted">No pupil is placed in this class.</p>}
        {roster.length > 0 && shown.length === 0 && <p className="text-sm text-fg-muted">No pupil matches.</p>}
        {addable.length > 1 && (
          <div>
            <Button variant="secondary" onClick={addAll}>
              Select all shown ({addable.length})
            </Button>
          </div>
        )}
        {chosenIds.length > 1 && (
          <RelationshipField
            label="Relationship to every pupil chosen"
            value={common.relationship}
            note={common.note}
            onChange={setAll}
            none="Not said"
          />
        )}
        {shown.length > 0 && (
          <ul
            aria-label="Pupils of your class"
            // A region that scrolls must be reachable by keyboard.
            tabIndex={0}
            className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {shown.map((p) => {
              const on = picked[p.id];
              return (
                <li key={p.id} className="px-3 py-1">
                  <CheckboxField
                    label={
                      <span>
                        <span className="font-semibold text-fg">{p.name}</span>{" "}
                        <span className="font-mono text-xs text-fg-muted">{p.admissionNo}</span>
                      </span>
                    }
                    checked={Boolean(on)}
                    disabled={!on && full}
                    onChange={(e) => toggle(p.id, e.target.checked)}
                  />
                  {on && (
                    <div className="pb-2 pl-8">
                      <RelationshipField
                        label={`Relationship to ${p.name}`}
                        value={on.relationship}
                        note={on.note}
                        onChange={(relationship, noteText) => setPicked((now) => ({ ...now, [p.id]: { relationship, note: noteText } }))}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-fg-muted" role="status">
          {chosenIds.length === 0 ? "No pupil chosen yet." : `${chosenIds.length} chosen${full ? ", the most at once" : ""}.`}
        </p>
      </section>

      <TextAreaField
        label="A note for the administrator (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={NOTE_MAX}
        rows={2}
        hint="For example, who the guardian is to the family, or where you met them."
      />

      {error && <Alert variant="error">{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          Send for approval
        </Button>
      </div>
    </form>
  );
}

const pupilNames = (s: SuggestionView) => {
  const names = s.pupils.map((p) => p.name);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
};

function Mine({
  items,
  onWithdraw,
  withdrawing,
}: {
  items: SuggestionView[];
  onWithdraw: (s: SuggestionView) => void;
  withdrawing: string | null;
}) {
  return (
    <ul aria-label="Your guardian suggestions" className="divide-y divide-line rounded-2xl border border-line bg-surface py-2 shadow-card">
      {items.map((s) => (
        <li key={s.id} className="space-y-1 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold wrap-break-word text-fg">
              {s.guardian.name}
              {s.guardian.phone ? <span className="font-normal text-fg-muted"> · {s.guardian.phone}</span> : null}
            </p>
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONES[s.status]}`}>{STATUS_LABELS[s.status]}</span>
          </div>
          <p className="text-sm wrap-break-word text-fg-2">
            For {pupilNames(s)}
            {s.pupils.length === 1 && relationshipLabel(s.pupils[0].relationship, s.pupils[0].relationshipNote)
              ? ` (${relationshipLabel(s.pupils[0].relationship, s.pupils[0].relationshipNote)})`
              : ""}
          </p>
          <p className="text-xs text-fg-muted">
            Sent {dayText(s.createdAt)}
            {s.status === "APPROVED" && s.decidedBy ? ` · approved by ${s.decidedBy}` : ""}
            {s.status === "DECLINED" && s.decidedBy ? ` · declined by ${s.decidedBy}` : ""}
          </p>
          {s.status === "DECLINED" && s.decisionReason && <p className="text-sm wrap-break-word text-fg">Reason: {s.decisionReason}</p>}
          {s.status === "PENDING" && (
            <div>
              <Button
                variant="ghost"
                onClick={() => onWithdraw(s)}
                loading={withdrawing === s.id}
                aria-label={`Withdraw the suggestion of ${s.guardian.name}`}
              >
                Withdraw
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/// The "Guardian suggestions" section of a class page: the button (while the branch allows it) and the teacher's own suggestions. Shown to a class teacher; empty and not allowed shows nothing.
export function GuardianSuggestions({ branchId, roster, may }: { branchId: string; roster: RosterPupil[]; may: boolean }) {
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SuggestionView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  const load = useCallback(async () => {
    const reply = await getJson("/api/v1/guardian-suggestions?as=mine");
    setFailed(!reply.ok);
    if (reply.ok) setItems(reply.data!.suggestions as SuggestionView[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading on arrival is what this effect is for
    void load();
  }, [load]);

  async function withdraw(s: SuggestionView) {
    setWithdrawing(s.id);
    const reply = await sendJson(`/api/v1/guardian-suggestions/${s.id}/withdraw`, "POST");
    setWithdrawing(null);
    notify(
      reply.ok
        ? { variant: "success", text: `Withdrawn: ${s.guardian.name}.` }
        : { variant: "error", text: reply.message ?? GENERIC_ERROR },
    );
    await load();
  }

  if (!may && (items === null || items.length === 0) && !failed) return null;
  return (
    <>
      <CollapsibleSection
        id="class-guardian-suggestions"
        title="Guardian suggestions"
        bodyClassName="mt-3 space-y-3"
        actions={may && roster.length > 0 && <Button onClick={() => setOpen(true)}>Suggest a guardian</Button>}
      >
        {failed && <p className="text-sm text-danger-fg">Couldn&apos;t load your suggestions.</p>}
        {items !== null && items.length === 0 && (
          <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
            {may
              ? "You have not suggested a guardian yet. Choose Suggest a guardian; an administrator approves it."
              : "You have no suggestions."}
          </p>
        )}
        {items !== null && items.length > 0 && <Mine items={items} onWithdraw={(s) => void withdraw(s)} withdrawing={withdrawing} />}
      </CollapsibleSection>
      <Dialog open={open} onClose={() => setOpen(false)} title="Suggest a guardian" wide closeOnOutside={false}>
        {/* The dialog only draws its content while open, so the form starts empty each time. */}
        <Form
          branchId={branchId}
          roster={roster}
          onClose={() => setOpen(false)}
          onSent={(text) => {
            setOpen(false);
            notify({ variant: "success", text });
            void load();
          }}
        />
      </Dialog>
    </>
  );
}
