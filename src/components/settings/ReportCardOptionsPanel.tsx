"use client";

import { useEffect, useState } from "react";
import { getJson, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { SwitchField } from "@/components/ui/SwitchField";

// Whether an optional subject a pupil does not take is named as "Not offered" or left out (the default): on report cards (task 0148) and on the student and parent portal (task
// 0159), a switch each. Beside the signatures on Settings, Branch settings and Results > Templates. A switch applies when flipped; the API decides who may and audits it.

const OPTIONS = [
  { path: "/api/v1/settings/report-card-options", label: 'Print "Not offered" for optional subjects a pupil does not take' },
  { path: "/api/v1/settings/portal-optional-subjects", label: 'Name them as "Not offered" on the student and parent portal' },
] as const;

function BranchOption({
  branch,
  showName,
  path,
  label,
}: {
  branch: { id: string; name: string };
  showName: boolean;
  path: string;
  label: string;
}) {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void getJson(`${path}?branchId=${encodeURIComponent(branch.id)}`).then((reply) => {
      if (!live) return;
      if (reply.ok) setOn(Boolean(reply.data!.showNotOffered));
      else setError(reply.message ?? "Couldn't load this setting.");
    });
    return () => {
      live = false;
    };
  }, [branch.id, path]);

  async function set(value: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const reply = await sendJson(path, "PUT", { branchId: branch.id, showNotOffered: value });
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
            {label}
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
          Optional subjects a pupil does not take
        </h2>
        <p className="text-sm text-fg-muted">
          Off: they are left out. On: they are named as &quot;Not offered&quot; and count in nothing; cards already published follow this
          too. The portal never shows their assignments, quizzes or materials.
        </p>
      </div>
      {branches.map((b) => OPTIONS.map((o) => <BranchOption key={`${b.id}${o.path}`} branch={b} showName={branches.length > 1} {...o} />))}
    </section>
  );
}
