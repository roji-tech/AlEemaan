"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { PasswordField } from "@/components/ui/PasswordField";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { NETWORK_ERROR, RATE_LIMITED, SESSION_ENDED, getJson, problemFor, sendJson } from "@/components/auth/postJson";
import { ROLE_LABELS } from "@/lib/roles";
import { displayName, type Member, type RoleName } from "./model";

// One person's role in every branch, set together (task 0180). Superadmins only (the API refuses everyone else). Only the branches that changed are sent, and they are saved all or none.
// Making someone an administrator asks for a fresh proof: the superadmin's own password, or the code from their authenticator.

type Row = { branchId: string; branchName: string; role: RoleName | null; locked: "PUPIL_OR_PARENT" | "UNDER_STANDING" | null };
type Data = { isSuperAdmin: boolean; branches: Row[] };

const CHOICES = [
  { value: "", label: "No access" },
  { value: "ADMIN", label: "Administrator" },
  { value: "TEACHING_STAFF", label: "Teaching staff" },
  { value: "NON_TEACHING_STAFF", label: "Non-teaching staff" },
];
const LOCKED = {
  PUPIL_OR_PARENT: "Signs in there as a pupil or parent: not changed here.",
  UNDER_STANDING: "Suspended or terminated there: lift it first.",
};

export function BranchRolesDialog({
  member,
  hasMfa,
  onClose,
  onSaved,
}: {
  member: Member | null;
  hasMfa: boolean;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  return (
    <Dialog
      open={member !== null}
      onClose={onClose}
      title={member ? `Branches and roles for ${displayName(member)}` : "Branches and roles"}
      description="What they are in each branch. Takes effect on their next request; no e-mail is sent."
    >
      {member && <RolesForm key={member.id} member={member} hasMfa={hasMfa} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function RolesForm({
  member,
  hasMfa,
  onClose,
  onSaved,
}: {
  member: Member;
  hasMfa: boolean;
  onClose: () => void;
  onSaved: (text: string) => void;
}) {
  const url = `/api/v1/members/${encodeURIComponent(member.id)}/branches`;
  const [data, setData] = useState<Data | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [proof, setProof] = useState("");
  const [proofError, setProofError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let gone = false;
    void getJson(url).then((reply) => {
      if (gone) return;
      if (!reply.ok) return setFormError(reply.message ?? "Couldn't load their branches.");
      const found = reply.data as unknown as Data;
      setData(found);
      setPicked(Object.fromEntries(found.branches.map((b) => [b.branchId, b.role ?? ""])));
    });
    return () => {
      gone = true;
    };
  }, [url]);

  const changes = (data?.branches ?? []).filter((b) => !b.locked && (picked[b.branchId] ?? "") !== (b.role ?? ""));
  const makesAdmin = changes.some((b) => picked[b.branchId] === "ADMIN");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (changes.length === 0) return onClose(); // nothing changed: nothing sent
    setFormError(null);
    setProofError(null);
    if (makesAdmin && !proof.trim())
      return setProofError(hasMfa ? "Enter the code from your authenticator." : "Enter your password to confirm.");
    setPending(true);
    const reply = await sendJson(url, "PUT", {
      roles: changes.map((b) => ({ branchId: b.branchId, role: picked[b.branchId] || null })),
      ...(makesAdmin
        ? {
            stepUp: {
              type: hasMfa ? (/^\d{6}$/.test(proof.trim()) ? "totp" : "recovery") : "password",
              value: hasMfa ? proof.trim() : proof,
            },
          }
        : {}),
    });
    setPending(false);
    if (reply.ok) {
      const said = changes.map((b) => {
        const role = picked[b.branchId] as RoleName | "";
        return `${b.branchName}: ${role ? ROLE_LABELS[role] : "no access"}`;
      });
      return onSaved(`Saved for ${displayName(member)}. ${said.join("; ")}.`);
    }
    const proofProblem = problemFor(reply, "stepUp.value");
    if (proofProblem) setProofError(proofProblem);
    else if (reply.status === 401) setFormError(SESSION_ENDED);
    else if (reply.status === 429) setFormError(RATE_LIMITED);
    else if (reply.status === 0) setFormError(NETWORK_ERROR);
    else setFormError(reply.message ?? "We couldn't save that. Please try again.");
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {!data ? (
        !formError && (
          <p className="text-sm text-fg-muted" aria-busy="true">
            Loading…
          </p>
        )
      ) : (
        <>
          {data.isSuperAdmin && (
            <p className="rounded-xl border border-line bg-surface-2 p-3 text-sm text-fg-2">
              A superadmin already administers every branch. These roles apply if that is removed.
            </p>
          )}
          <div className="space-y-3">
            {data.branches.map((b) =>
              b.locked ? (
                <div key={b.branchId}>
                  <p className="text-sm font-semibold text-fg">{b.branchName}</p>
                  <p className="text-sm text-fg-muted">
                    {b.role ? `${ROLE_LABELS[b.role]}. ` : ""}
                    {LOCKED[b.locked]}
                  </p>
                </div>
              ) : (
                <SelectField
                  key={b.branchId}
                  label={b.branchName}
                  name={`role-${b.branchId}`}
                  value={picked[b.branchId] ?? ""}
                  onChange={(e) => setPicked((was) => ({ ...was, [b.branchId]: e.target.value }))}
                  options={CHOICES}
                  disabled={pending}
                />
              ),
            )}
          </div>
          {makesAdmin &&
            (hasMfa ? (
              <TextField
                label="Authenticator code"
                name="stepUp"
                value={proof}
                onChange={(e) => setProof(e.target.value)}
                error={proofError}
                hint="The 6-digit code from your authenticator app, or one of your recovery codes."
                autoComplete="one-time-code"
                disabled={pending}
              />
            ) : (
              <PasswordField
                label="Your password"
                name="stepUp"
                value={proof}
                onChange={(e) => setProof(e.target.value)}
                error={proofError}
                hint="Confirm it is you before making someone an administrator."
                autoComplete="current-password"
                disabled={pending}
              />
            ))}
        </>
      )}
      {formError && <Alert variant="error">{formError}</Alert>}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:items-center sm:justify-end">
        {data && (
          <p className="text-sm text-fg-muted sm:mr-auto" aria-live="polite">
            {changes.length === 0 ? "No changes yet" : changes.length === 1 ? "1 change" : `${changes.length} changes`}
          </p>
        )}
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending} disabled={!data || changes.length === 0}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
