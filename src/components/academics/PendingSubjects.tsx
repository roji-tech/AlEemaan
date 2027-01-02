"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Collection, Item, ItemTile } from "@/components/ui/Collection";
import { Dialog } from "@/components/ui/Dialog";
import { BookOpenIcon } from "@/components/ui/icons";
import { TextField } from "@/components/ui/TextField";
import { sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import type { PendingSubject } from "@/lib/academics/subject-catalog-rules";
import { Lead, Second } from "@/components/names/Names";

// "Waiting for approval" on the subject catalogue (task 0157): subjects a branch added that the catalogue does not have. The superadmin approves one with its code, or rejects it. Presentation
// only: the API decides who may, works the list out again, and answers in words.

const SHOWN_AT_FIRST = 5;

const approvedText = (done: { name: string; code: string; linked: number; keptCode: string[] }) => {
  const text = `${done.name} is in the catalogue with the code ${done.code}, linked to ${done.linked} ${done.linked === 1 ? "branch" : "branches"}.`;
  return done.keptCode.length > 0
    ? `${text} Code not changed in ${done.keptCode.join(", ")}: another subject there already uses ${done.code}.`
    : text;
};

export function PendingSubjects({ pending, onDone }: { pending: PendingSubject[]; onDone: (text: string) => void | Promise<void> }) {
  const [all, setAll] = useState(false);
  const [approving, setApproving] = useState<PendingSubject | null>(null);
  const [rejecting, setRejecting] = useState<PendingSubject | null>(null);
  if (pending.length === 0) return null;
  return (
    <section aria-labelledby="pending-heading" className="space-y-3 rounded-2xl border border-warn-line p-4">
      <div>
        <h3 id="pending-heading" className="font-semibold text-fg">
          Waiting for approval ({pending.length})
        </h3>
        <p className="mt-0.5 text-sm text-fg-muted">Added in a branch and not in the catalogue yet. They already work in their branches.</p>
      </div>
      <Collection label="Subjects waiting for approval" view="list" state="ready">
        {(all ? pending : pending.slice(0, SHOWN_AT_FIRST)).map((p) => (
          <Item
            key={p.name}
            leading={
              <ItemTile>
                <BookOpenIcon className="h-5 w-5" />
              </ItemTile>
            }
            name={p.name}
            title={<Lead english={p.name} arabic={p.arabicText} />}
            subtitle={p.arabicText ? <Second english={p.name} arabic={p.arabicText} /> : undefined}
            facts={[{ label: "In", value: p.branches.map((b) => (b.code ? `${b.branchName} (${b.code})` : b.branchName)).join(", ") }]}
            actionsStyle="buttons"
            actions={[
              { id: "approve", label: "Approve", ariaLabel: `Approve ${p.name}`, variant: "primary", onClick: () => setApproving(p) },
              { id: "reject", label: "Reject", ariaLabel: `Reject ${p.name}`, variant: "ghost", onClick: () => setRejecting(p) },
            ]}
          />
        ))}
      </Collection>
      {pending.length > SHOWN_AT_FIRST && (
        <Button variant="ghost" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${pending.length}`}
        </Button>
      )}
      <ApproveDialog
        key={`approve-${approving?.name ?? ""}`}
        item={approving}
        onClose={() => setApproving(null)}
        onDone={async (text) => {
          setApproving(null);
          await onDone(text);
        }}
      />
      <RejectDialog
        key={`reject-${rejecting?.name ?? ""}`}
        item={rejecting}
        onClose={() => setRejecting(null)}
        onDone={async (text) => {
          setRejecting(null);
          await onDone(text);
        }}
      />
    </section>
  );
}

type Asked = { item: PendingSubject | null; onClose: () => void; onDone: (text: string) => void | Promise<void> };

function ApproveDialog({ item, onClose, onDone }: Asked) {
  const [code, setCode] = useState(item?.code ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!item) return null;
  async function approve(event: FormEvent) {
    event.preventDefault();
    if (code.trim() === "") return setProblem("Give the subject code.");
    setBusy(true);
    setProblem(null);
    const reply = await sendJson("/api/v1/subject-catalog/pending/approve", "POST", { name: item!.name, code: code.trim() });
    setBusy(false);
    if (!reply.ok) return setProblem(say(reply, "That didn't work."));
    await onDone(approvedText(reply.data as Parameters<typeof approvedText>[0]));
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Approve ${item.name}`}
      description={`The code is set on this subject in: ${item.branches.map((b) => b.branchName).join(", ")}.`}
    >
      <form onSubmit={(e) => void approve(e)} className="mt-4 space-y-4" noValidate>
        <TextField label="Subject code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={12} autoComplete="off" />
        {problem && <Alert variant="error">{problem}</Alert>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Approve
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function RejectDialog({ item, onClose, onDone }: Asked) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!item) return null;
  async function reject() {
    setBusy(true);
    setProblem(null);
    const reply = await sendJson("/api/v1/subject-catalog/pending/reject", "POST", { name: item!.name });
    setBusy(false);
    if (!reply.ok) return setProblem(say(reply, "That didn't work."));
    await onDone(`${item!.name} was kept out of the catalogue. The branches keep their subject.`);
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Reject ${item.name}?`}
      description="It is kept out of the catalogue and not asked about again. The branches keep their subject. You can restore it later from the archived subjects."
    >
      <div className="mt-4 space-y-4">
        {problem && <Alert variant="error">{problem}</Alert>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void reject()}>
            Reject
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
