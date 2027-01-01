"use client";

import { useEffect, useRef, useState } from "react";
import { getJson, sendJson } from "@/components/auth/postJson";
import { SignatureSlot } from "@/components/signatures/SignatureSlot";
import { Alert } from "@/components/ui/Alert";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { SegmentedField } from "@/components/ui/SegmentedField";
import { SwitchField } from "@/components/ui/SwitchField";
import {
  SIZE_STEPS,
  STAMP_POSITIONS,
  heightClass,
  heightMillimetres,
  type SignatureKind,
  type SignatureSettings,
  type StampPosition,
} from "@/lib/signatures/rules";

// Signatures and the stamp for report cards (task 0146), per school: Settings > Report signatures (superadmin) and Results > Templates (an administrator of the school). The switch and the
// sizes save as they change; the preview shows the pictures at the chosen sizes on white paper.

type Images = { principal: string | null; stamp: string | null };
type SizeKey = "principal" | "stamp" | "teacher";

const POSITION_LABELS: Record<StampPosition, string> = {
  AUTO: "Automatic",
  LEFT: "Left",
  LEFT_MIDDLE: "Mid-left",
  MIDDLE: "Middle",
  RIGHT_MIDDLE: "Mid-right",
  RIGHT: "Right",
};
const POSITIONS: { value: StampPosition; label: string }[] = STAMP_POSITIONS.map((value) => ({ value, label: POSITION_LABELS[value] }));

const SIZES: { key: SizeKey; kind: SignatureKind; label: string }[] = [
  { key: "principal", kind: "PRINCIPAL", label: "Principal's signature size" },
  { key: "stamp", kind: "STAMP", label: "Stamp size" },
  { key: "teacher", kind: "TEACHER", label: "Class teacher's signature size" },
];

/// A picture at the card's size, or a scribble of the same height where none is uploaded.
function Sample({ kind, size, src, label }: { kind: SignatureKind; size: number; src: string | null; label: string }) {
  const height = `${heightClass(kind, size)} w-auto max-w-full`;
  return (
    <figure className="flex min-w-0 flex-col items-center justify-end gap-1">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data: address
        <img src={src} alt="" className={`${height} object-contain`} />
      ) : kind === "STAMP" ? (
        <svg viewBox="0 0 40 40" aria-hidden="true" className={`${height} text-neutral-400`}>
          <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />
        </svg>
      ) : (
        <svg viewBox="0 0 120 40" aria-hidden="true" className={`${height} text-neutral-400`}>
          <path
            d="M4 30c10-30 18-22 14-6s14 4 20-8 8 22 18 8 12-18 14 0 14 2 22-6 16 4 24-2"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      )}
      <figcaption className="w-full border-t border-dashed border-neutral-500 pt-1 text-center text-xs text-neutral-700">
        {label}
      </figcaption>
    </figure>
  );
}

function SchoolSignatures({ branch, showName }: { branch: { id: string; name: string }; showName: boolean }) {
  const [settings, setSettings] = useState<SignatureSettings | null>(null);
  const [images, setImages] = useState<Images>({ principal: null, stamp: null });
  const [defaultStamp, setDefaultStamp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout> | null; patch: Partial<SignatureSettings> }>({ timer: null, patch: {} });
  const base = `/api/v1/settings/report-signatures`;

  useEffect(() => {
    let live = true;
    void getJson(`${base}?branchId=${encodeURIComponent(branch.id)}`).then((reply) => {
      if (!live) return;
      if (!reply.ok) return setError(reply.message ?? "Couldn't load these settings.");
      setError(null);
      setSettings(reply.data!.settings as SignatureSettings);
      setImages(reply.data!.images as Images);
      setDefaultStamp(reply.data!.defaultStamp as string | null);
    });
    return () => {
      live = false;
    };
  }, [base, branch.id]);

  async function send() {
    const patch = waiting.current.patch;
    waiting.current = { timer: null, patch: {} };
    if (Object.keys(patch).length === 0) return;
    const reply = await sendJson(base, "PUT", { branchId: branch.id, ...patch });
    setError(reply.ok ? null : (reply.message ?? "That didn't work."));
  }

  /// Shown at once; saved when the control has been still for a moment (a slider moves through every step on the way).
  function change(patch: Partial<SignatureSettings>, wait: number) {
    setSettings((s) => s && { ...s, ...patch });
    if (waiting.current.timer) clearTimeout(waiting.current.timer);
    waiting.current = { patch: { ...waiting.current.patch, ...patch }, timer: setTimeout(() => void send(), wait) };
  }

  const body = (
    <>
      {error && <Alert variant="error">{error}</Alert>}
      {!settings ? (
        !error && (
          <p className="text-sm text-fg-muted" aria-busy="true">
            Loading…
          </p>
        )
      ) : (
        <div className="space-y-4">
          <SwitchField
            label={
              <span>
                Print signatures and the stamp on report cards
                {showName && <span className="sr-only"> ({branch.name})</span>}
              </span>
            }
            checked={settings.enabled}
            onChange={(e) => change({ enabled: e.target.checked }, 0)}
          />
          <SwitchField
            label={<span>Print the school stamp</span>}
            checked={settings.stampEnabled}
            disabled={!settings.enabled}
            onChange={(e) => change({ stampEnabled: e.target.checked }, 0)}
          />
          <SwitchField
            label={
              <span>
                Print the stamp on previews too
                <span className="block text-xs text-fg-muted">A stamped preview also prints that it is not published.</span>
              </span>
            }
            checked={settings.stampOnPreview}
            disabled={!settings.enabled || !settings.stampEnabled}
            onChange={(e) => change({ stampOnPreview: e.target.checked }, 0)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <SignatureSlot
              title="Principal's signature"
              hint="Signed on plain white paper and photographed or scanned. The paper is removed."
              src={images.principal}
              endpoint={`${base}/principal?branchId=${encodeURIComponent(branch.id)}`}
              onChanged={(principal) => setImages((i) => ({ ...i, principal }))}
            />
            <SignatureSlot
              title="School stamp"
              hint={
                images.stamp
                  ? "Stamped on plain white paper and photographed or scanned."
                  : defaultStamp
                    ? "The school's own stamp is printed. Upload one to replace it (stamped on plain white paper, photographed or scanned)."
                    : "No stamp is printed until you upload one (stamped on plain white paper, photographed or scanned)."
              }
              src={images.stamp}
              fallback={defaultStamp}
              endpoint={`${base}/stamp?branchId=${encodeURIComponent(branch.id)}`}
              onChanged={(stamp) => setImages((i) => ({ ...i, stamp }))}
            />
          </div>
          <p className="text-sm text-fg-muted">Each class teacher uploads their own signature on their Account page.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            {SIZES.filter((s) => s.key !== "stamp" || settings.stampEnabled).map((s) => (
              <label key={s.key} className="block min-w-0 text-sm font-semibold text-fg">
                {s.label}
                <input
                  type="range"
                  min={1}
                  max={SIZE_STEPS}
                  step={1}
                  value={settings[s.key]}
                  onChange={(e) => change({ [s.key]: Number(e.target.value) }, 500)}
                  aria-valuetext={`${settings[s.key]} of ${SIZE_STEPS}, about ${heightMillimetres(s.kind, settings[s.key])} millimetres tall`}
                  className="mt-1 h-11 w-full accent-brand-strong"
                />
                <span aria-hidden="true" className="block text-xs font-normal text-fg-muted">
                  {settings[s.key]} of {SIZE_STEPS} · about {heightMillimetres(s.kind, settings[s.key])} mm tall
                </span>
              </label>
            ))}
          </div>
          {settings.stampEnabled && (
            <SegmentedField
              label="Where the stamp lies along the bottom of the card"
              name={`stamp-position-${branch.id}`}
              value={settings.stampPosition}
              options={POSITIONS}
              wrap
              onChange={(stampPosition) => change({ stampPosition: stampPosition as StampPosition }, 0)}
            />
          )}
          <div aria-label="Preview on paper" role="group" className="rounded-xl border border-line bg-white p-4">
            <div className="grid grid-cols-3 items-end gap-3">
              <Sample kind="TEACHER" size={settings.teacher} src={null} label="Class teacher" />
              <Sample kind="PRINCIPAL" size={settings.principal} src={images.principal} label="Principal" />
              {settings.stampEnabled && <Sample kind="STAMP" size={settings.stamp} src={images.stamp ?? defaultStamp} label="Stamp" />}
            </div>
          </div>
          <p className="text-xs text-fg-muted">
            The stamp is laid over the foot of the comments and may cover what is under it, as on paper. It never makes a card longer, and
            it is never taller than the comments. Large signature sizes can still push a full report card onto a second page.
          </p>
        </div>
      )}
    </>
  );

  if (!showName) return <div className="space-y-3">{body}</div>;
  return (
    <CollapsibleSection
      id={`report-signatures:${branch.id}`}
      title={branch.name}
      headingLevel={3}
      className="border-t border-line pt-3"
      bodyClassName="space-y-3 pt-2"
    >
      {body}
    </CollapsibleSection>
  );
}

export function ReportSignaturesPanel({ branches }: { branches: readonly { id: string; name: string }[] }) {
  if (branches.length === 0) return null;
  return (
    <section
      aria-labelledby="report-signatures-heading"
      className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card print:hidden"
    >
      <div>
        <h2 id="report-signatures-heading" className="text-base font-semibold text-fg">
          Report card signatures and stamp
        </h2>
        <p className="mt-1 text-sm text-fg-muted">
          Optional. They appear on published results of the current session (and the stamp on previews, if switched on). Without a signature
          a card keeps its line to sign on.
          {branches.length === 1 ? ` ${branches[0].name}.` : ""}
        </p>
      </div>
      {branches.map((b) => (
        <SchoolSignatures key={b.id} branch={b} showName={branches.length > 1} />
      ))}
    </section>
  );
}
