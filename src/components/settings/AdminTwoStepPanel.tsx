"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { getJson, sendJson } from "@/components/auth/postJson";
import { StepUpModal, type StepUpProof } from "@/components/settings/StepUpModal";

// Task 0197: whether administrators must use two-step verification. One choice for the school; changing it asks for a fresh proof, and turning it on needs two-step
// verification on the person's own account first.
type View = { required: boolean; available: boolean; callerEnrolled: boolean; administratorsWithout: number };
const API = "/api/v1/settings/admin-two-step";
const LABEL = "Administrators must use two-step verification";

export function AdminTwoStepPanel() {
  const [view, setView] = useState<View | null>(null);
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void getJson(API).then((reply) => {
      if (!live) return;
      if (reply.ok) setView(reply.data as unknown as View);
      else setLoadFailed(true);
    });
    return () => {
      live = false;
    };
  }, []);

  async function confirm(stepUp: StepUpProof) {
    setSaving(true);
    setError(null);
    const reply = await sendJson(API, "PATCH", { required: wanted, stepUp });
    setSaving(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    setView(reply.data as unknown as View);
    setWanted(null);
  }

  const blocked = view !== null && !view.required && (!view.available || !view.callerEnrolled);
  const without = view?.administratorsWithout ?? 0;

  return (
    <section aria-labelledby="admin-two-step-heading" className="space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div>
        <h2 id="admin-two-step-heading" className="text-base font-semibold text-fg">
          Two-step verification for administrators
        </h2>
        <p className="mt-1 text-sm text-fg-muted">
          While this is on, an administrator who has not set it up can sign in and set it up, and do nothing else until they have. Tell them
          before you turn it on.
        </p>
      </div>
      {loadFailed && <Alert variant="error">Couldn&apos;t load this setting.</Alert>}
      {view === null ? (
        !loadFailed && <p className="text-sm text-fg-muted">Loading…</p>
      ) : (
        <>
          <CheckboxField
            label={LABEL}
            checked={view.required}
            disabled={blocked || saving}
            onChange={(e) => {
              setError(null);
              setWanted(e.target.checked);
            }}
          />
          {!view.available ? (
            <p className="text-sm text-fg-muted">Two-step verification is not set up on this server, so it cannot be required.</p>
          ) : blocked ? (
            <p className="text-sm text-fg-muted">
              Turn two-step verification on for your own account first, on{" "}
              <Link href="/account" className="inline-flex min-h-11 items-center font-semibold text-brand-fg underline">
                Account
              </Link>
              .
            </p>
          ) : without > 0 ? (
            <p className="text-sm text-fg-muted">
              {without === 1 ? "1 administrator has" : `${without} administrators have`} not set it up.
            </p>
          ) : (
            <p className="text-sm text-fg-muted">Every administrator has set it up.</p>
          )}
        </>
      )}
      <StepUpModal
        open={wanted !== null}
        onClose={() => setWanted(null)}
        onConfirm={confirm}
        hasMfa={view?.callerEnrolled ?? false}
        change={wanted === null ? null : { field: LABEL, fromValue: wanted ? "No" : "Yes", toValue: wanted ? "Yes" : "No" }}
        saving={saving}
        error={error}
        description="Changing who must use two-step verification needs your authenticator code or password again."
      />
    </section>
  );
}
