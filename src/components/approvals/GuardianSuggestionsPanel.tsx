"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GENERIC_ERROR, getJson, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/TextAreaField";
import { useToast } from "@/components/ui/Toaster";
import { dayText, relationshipLabel } from "@/components/guardians/model";
import { REASON_MAX, STATUS_LABELS, type SuggestionView } from "@/lib/guardians/suggestion-rules";

// Guardian suggestions waiting for a decision (task 0194): what class teachers suggested, for the branches this administrator runs. Approving does what Add guardian does, for every pupil of
// the suggestion at once; declining needs a reason the teacher will read. Presentation only: the API decides who may decide and checks everything again.

const TONES: Record<SuggestionView["status"], string> = {
  PENDING: "border-warn-line bg-warn-bg text-warn-fg",
  APPROVED: "border-ok-line bg-ok-bg text-ok-fg",
  DECLINED: "border-danger-line bg-danger-bg text-danger-fg",
  WITHDRAWN: "border-line bg-surface-2 text-fg-muted",
};

function Card({ s, onDecided }: { s: SuggestionView; onDecided: (text: string) => void }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = s.status === "PENDING";

  async function decide(decision: "approve" | "decline") {
    if (decision === "decline" && !reason.trim()) return setError("Say why you are declining: the teacher will read it.");
    setBusy(decision);
    setError(null);
    const reply = await sendJson(`/api/v1/guardian-suggestions/${s.id}/decision`, "POST", {
      decision,
      ...(decision === "decline" ? { reason: reason.trim() } : {}),
    });
    setBusy(null);
    if (!reply.ok) return setError(reply.message ?? GENERIC_ERROR);
    const pupils = s.pupils.length === 1 ? s.pupils[0].name : `${s.pupils.length} pupils`;
    onDecided(
      decision === "approve"
        ? `Approved: ${s.guardian.name} is now the guardian of ${pupils}.`
        : `Declined: ${s.guardian.name} for ${pupils}.`,
    );
  }

  return (
    <li className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold wrap-break-word text-fg">
            {s.guardian.name}{" "}
            <span className="text-xs font-semibold text-fg-muted">{s.guardian.isNew ? "New guardian" : "Already a guardian here"}</span>
          </p>
          <p className="text-xs break-all text-fg-muted">
            {[s.guardian.phone, s.guardian.email].filter(Boolean).join(" · ") || "No phone or e-mail"}
          </p>
          {s.guardian.alsoGuardianOf.length > 0 && (
            <p className="text-xs text-fg-muted">Guardian of {s.guardian.alsoGuardianOf.join(", ")} already</p>
          )}
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONES[s.status]}`}>{STATUS_LABELS[s.status]}</span>
      </div>
      <p className="text-xs text-fg-muted">
        Suggested by {s.requestedBy} · {s.branch.name} · {dayText(s.createdAt)}
      </p>
      <ul aria-label={`Pupils for ${s.guardian.name}`} className="divide-y divide-line rounded-xl border border-line">
        {s.pupils.map((p) => (
          <li key={p.studentId} className="flex flex-wrap items-center justify-between gap-x-3 px-3 py-2">
            <span className="text-sm wrap-break-word text-fg">
              {p.name} <span className="font-mono text-xs text-fg-muted">{p.admissionNo}</span>
              {p.className ? <span className="text-xs text-fg-muted"> · {p.className}</span> : null}
            </span>
            <span className="text-xs text-fg-muted">
              {relationshipLabel(p.relationship, p.relationshipNote) ?? "Relationship not said"}
            </span>
          </li>
        ))}
      </ul>
      {s.note && <p className="text-sm wrap-break-word text-fg-2">Note: {s.note}</p>}
      {!waiting && (
        <p className="text-xs text-fg-muted">
          {s.status === "APPROVED" ? "Approved" : "Declined"}
          {s.decidedBy ? ` by ${s.decidedBy}` : ""}
          {s.decidedAt ? ` on ${dayText(s.decidedAt)}` : ""}
          {s.decisionReason ? `: ${s.decisionReason}` : ""}
        </p>
      )}
      {error && <Alert variant="error">{error}</Alert>}
      {waiting && (
        <div className="space-y-3">
          {declining && (
            <TextAreaField
              label={`Why are you declining ${s.guardian.name}?`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={REASON_MAX}
              rows={2}
              hint="The teacher reads this."
            />
          )}
          <div className="flex flex-wrap gap-2">
            {declining ? (
              <>
                <Button variant="danger" loading={busy === "decline"} disabled={busy !== null} onClick={() => void decide("decline")}>
                  Decline suggestion
                </Button>
                <Button variant="ghost" disabled={busy !== null} onClick={() => (setDeclining(false), setError(null))}>
                  Cancel
                </Button>
              </>
            ) : (
              <>
                <Button
                  loading={busy === "approve"}
                  disabled={busy !== null}
                  onClick={() => void decide("approve")}
                  aria-label={`Approve ${s.guardian.name} for ${s.pupils.length === 1 ? s.pupils[0].name : `${s.pupils.length} pupils`}`}
                >
                  Approve
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => setDeclining(true)}
                  aria-label={`Decline ${s.guardian.name}`}
                >
                  Decline
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function GuardianSuggestionsPanel() {
  const router = useRouter();
  const { notify } = useToast();
  const [status, setStatus] = useState<"waiting" | "decided">("waiting");
  // The answer is kept with the list it answers, so a slow older one is never shown under the other list.
  const [answer, setAnswer] = useState<{ status: "waiting" | "decided"; items: SuggestionView[]; error: string | null } | null>(null);

  const load = useCallback(async (which: "waiting" | "decided") => {
    const reply = await getJson(`/api/v1/guardian-suggestions?as=review&status=${which}`);
    setAnswer(
      reply.ok
        ? { status: which, items: reply.data!.suggestions as SuggestionView[], error: null }
        : { status: which, items: [], error: reply.message ?? GENERIC_ERROR },
    );
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading when the list changes is what this effect is for
    void load(status);
  }, [load, status]);

  const shown = answer?.status === status ? answer : null;
  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        A class teacher suggested these guardians for pupils of their class. Nothing is linked until you approve. Approving does what Add
        guardian does, for every pupil listed.
      </p>
      <div role="group" aria-label="Which suggestions" className="flex flex-wrap gap-2">
        <Button
          variant={status === "waiting" ? "primary" : "secondary"}
          aria-pressed={status === "waiting"}
          onClick={() => setStatus("waiting")}
        >
          Waiting
        </Button>
        <Button
          variant={status === "decided" ? "primary" : "secondary"}
          aria-pressed={status === "decided"}
          onClick={() => setStatus("decided")}
        >
          Decided
        </Button>
      </div>
      {!shown && (
        <p className="text-sm text-fg-muted" aria-busy="true">
          Loading…
        </p>
      )}
      {shown?.error && <Alert variant="error">{shown.error}</Alert>}
      {shown && !shown.error && shown.items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
          {status === "waiting" ? "No guardian suggestions are waiting for you." : "No suggestion has been decided yet."}
        </p>
      )}
      {shown && shown.items.length > 0 && (
        <ul aria-label={status === "waiting" ? "Suggestions waiting" : "Suggestions decided"} className="space-y-3">
          {shown.items.map((s) => (
            <Card
              key={s.id}
              s={s}
              onDecided={(text) => {
                notify({ variant: "success", text });
                void load(status);
                router.refresh();
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
