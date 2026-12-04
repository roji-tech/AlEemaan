"use client";

import { useEffect, useState } from "react";
import { getJson, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { SwitchField } from "@/components/ui/SwitchField";

// What a branch's report cards print (task 0148): whether an optional subject a pupil does not take is named as "Not offered", or left off (the default). Beside the signatures on
// Settings, Branch settings and Results > Templates. A switch applies when flipped; the API decides who may and audits it.

function BranchOption({ branch, showName }: { branch: { id: string; name: string }; showName: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void getJson(`/api/v1/settings/report-card-options?branchId=${encodeURIComponent(branch.id)}`).then((reply) => {
      if (!live) return;
      if (reply.ok) setOn(Boolean(reply.data!.showNotOffered));
      else setError(reply.message ?? "Couldn't load this setting.");
    });
    return () => {
      live = false;
    };
  }, [branch.id]);

  async function set(value: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const reply = await sendJson("/api/v1/settings/report-card-options", "PUT", { branchId: branch.id, showNotOffered: value });
    setBusy(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    setOn(Boolean(reply.data!.showNotOffered));
  }

  return (
    <div>
      {error && <Alert variant="error">{error}</Alert>}
      <SwitchField
        label={
          <span>
            Print &quot;Not offered&quot; for optional subjects a pupil does not take
            {showName ? <span className="text-fg-muted"> ({branch.name})</span> : null}
          </span>
        }
        checked={on === true}
        disabled={busy || on === null}
        onChange={(e) => void set(e.target.checked)}
      />
    </div>
  );
}

export function ReportCardOptionsPanel({ branches }: { branches: { id: string; name: string }[] }) {
  if (branches.length === 0) return null;
  return (
    <section aria-labelledby="report-card-options-heading" className="space-y-2 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div>
        <h2 id="report-card-options-heading" className="text-base font-semibold text-fg">
          Optional subjects on report cards
        </h2>
        <p className="text-sm text-fg-muted">
          Off: they are left off the card. On: they are named as &quot;Not offered&quot; and count in nothing. Cards already published
          follow this too.
        </p>
      </div>
      {branches.map((b) => (
        <BranchOption key={b.id} branch={b} showName={branches.length > 1} />
      ))}
    </section>
  );
}
