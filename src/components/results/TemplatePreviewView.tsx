"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/SelectField";
import { TONE } from "@/components/ui/tone";
import { ReportCard } from "@/components/results/ReportCard";
import type { TemplatePreview } from "@/lib/results/template-preview";

// Results > Templates > Preview (task 0160): the report cards of the templates with empty scores, on screen and on paper (one card to a page). Presentation only: the preview APIs decide who
// may see them. A sample says so, on screen and in print.

export type PreviewTarget = { school: boolean; branchId?: string; templateId?: string };

function PreviewCard({ target, first, origin }: { target: PreviewTarget; first: TemplatePreview; origin: string }) {
  const [preview, setPreview] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function showClass(classGroupId: string) {
    setBusy(true);
    const query = new URLSearchParams({ branchId: target.branchId!, templateId: preview.templateId, classGroupId });
    const reply = await getJson(`/api/v1/results/templates/preview?${query}`);
    setBusy(false);
    if (!reply.ok) return setError(say(reply, "Couldn't load that class."));
    setError(null);
    setPreview((reply.data as unknown as { previews: TemplatePreview[] }).previews[0]);
  }

  return (
    <section aria-label={preview.name} className="space-y-3 print:break-after-page print:space-y-1 print:last:break-after-auto">
      <div className="space-y-2 print:hidden">
        <h2 className="text-lg font-semibold tracking-tight text-fg">{preview.name}</h2>
        {preview.classes.length > 1 && (
          <div className="max-w-xs">
            <SelectField
              label={`Class shown for ${preview.name}`}
              value={preview.classGroupId ?? ""}
              disabled={busy}
              onChange={(e) => void showClass(e.target.value)}
              options={preview.classes.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
        )}
        {preview.notes.length > 0 && (
          <ul aria-label={`Notes about ${preview.name}`} className={`rounded-xl border px-3 py-2 text-sm ${TONE.warn.chip}`}>
            {preview.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        {error && <Alert variant="error">{error}</Alert>}
      </div>
      <p className="hidden text-center text-xs font-bold tracking-widest uppercase print:block print:text-black">
        Sample: not a pupil&apos;s report card
      </p>
      <ReportCard card={preview.card} origin={origin} />
    </section>
  );
}

export function TemplatePreviewView({ target }: { target: PreviewTarget }) {
  const [previews, setPreviews] = useState<TemplatePreview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const { school, branchId, templateId } = target;

  const load = useCallback(async () => {
    const query = new URLSearchParams();
    if (!school && branchId) query.set("branchId", branchId);
    if (templateId) query.set("templateId", templateId);
    const path = school ? "/api/v1/school-templates/preview" : "/api/v1/results/templates/preview";
    const reply = await getJson(`${path}?${query}`);
    if (!reply.ok) return setError(say(reply, "Couldn't load the preview."));
    setOrigin(window.location.origin);
    setPreviews((reply.data as unknown as { previews: TemplatePreview[] }).previews);
  }, [school, branchId, templateId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading on opening is exactly what this effect is for
    void load();
  }, [load]);

  const back = school ? "/results?tab=school-templates" : `/results?tab=templates&branch=${encodeURIComponent(branchId ?? "")}`;
  return (
    <div className="space-y-6">
      <div className="space-y-2 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={back} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-fg hover:underline">
            ← Back to {school ? "School templates" : "Templates"}
          </Link>
          <Button onClick={() => window.print()} disabled={!previews?.length}>
            Print
          </Button>
        </div>
        <p className="text-sm text-fg-muted">A sample with empty scores. No pupil&apos;s information is shown.</p>
        {error && <Alert variant="error">{error}</Alert>}
      </div>
      {previews === null ? (
        !error && (
          <p className="text-sm text-fg-muted" aria-busy="true">
            Loading…
          </p>
        )
      ) : previews.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-fg-muted">
          No templates to preview.
        </p>
      ) : (
        previews.map((p) => <PreviewCard key={p.templateId} target={target} first={p} origin={origin} />)
      )}
    </div>
  );
}
