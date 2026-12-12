"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextAreaField } from "@/components/ui/TextAreaField";
import { getJson, sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import type { TemplateView } from "@/components/results/template-types";
import { lookWords, sameLook, type EarlierLook, type Look } from "@/lib/results/template-looks-rules";

// Earlier looks of one result template (task 0184): the look it has now and the ones it had before, each with a button to go back to it. Going back is an ordinary change of the template
// (the same request the Edit form sends), so the same rules apply, including a superadmin's approval where the branch asks for it. Presentation only: the API decides.
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function TemplateLooksDialog({
  template,
  layouts,
  onClose,
  onDone,
}: {
  template: TemplateView;
  layouts: { code: string; name: string }[];
  onClose: () => void;
  onDone: (text: string) => void | Promise<void>;
}) {
  const [looks, setLooks] = useState<{ current: Look; earlier: EarlierLook[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [needReason, setNeedReason] = useState(false);
  const [reason, setReason] = useState("");
  const [chosen, setChosen] = useState<number | null>(null);
  const cardName = (code: string) => layouts.find((l) => l.code === code)?.name ?? code;

  useEffect(() => {
    let live = true;
    void getJson(`/api/v1/results/templates/${encodeURIComponent(template.id)}/looks`).then((reply) => {
      if (!live) return;
      if (reply.ok) setLooks(reply.data as unknown as { current: Look; earlier: EarlierLook[] });
      else setError(say(reply, "Couldn't load the earlier looks."));
    });
    return () => {
      live = false;
    };
  }, [template.id]);

  async function chooseLook(index: number) {
    const entry = looks?.earlier[index];
    if (!entry || busy !== null) return;
    setBusy(index);
    setError(null);
    const reply = await sendJson(`/api/v1/results/templates/${encodeURIComponent(template.id)}`, "PATCH", {
      layoutCode: entry.look.layoutCode,
      layoutOptions: entry.look.layoutCode === null ? null : entry.look.options,
      ...(needReason && reason.trim() ? { reason: reason.trim() } : {}),
    });
    setBusy(null);
    if (reply.ok) {
      const pending = (reply.data as { pending?: boolean } | undefined)?.pending === true;
      return void (await onDone(
        pending
          ? "The look was sent to a superadmin for approval. Report cards keep the present look until it is approved."
          : `${template.name} now has the look it had until ${when(entry.replacedAt)}.`,
      ));
    }
    if (reply.status === 400 && (reply.details ?? []).some((d) => d.path.endsWith("reason"))) {
      setNeedReason(true);
      setChosen(index);
      return setError(say(reply, "Say why this change is needed."));
    }
    setError(say(reply, "The look could not be changed."));
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Earlier looks of ${template.name}`}
      description="Going back to a look changes the template's card and its switches only. Report cards already published keep the look they were published with."
      wide
    >
      <div className="mt-4 space-y-4">
        {!looks && !error && <p className="text-sm text-fg-2">Loading…</p>}
        {looks && (
          <>
            <p className="text-sm">
              <span className="font-semibold">Now:</span> {lookWords(looks.current, cardName)}
            </p>
            {looks.earlier.length === 0 ? (
              <p className="text-sm text-fg-2">
                Nothing earlier is recorded. A look appears here once the template&apos;s look has been changed and saved.
              </p>
            ) : (
              <ul className="space-y-2" aria-label="Earlier looks">
                {looks.earlier.map((entry, index) => (
                  <li
                    key={`${entry.replacedAt}-${index}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{lookWords(entry.look, cardName)}</p>
                      <p className="text-xs text-fg-2">
                        Replaced {when(entry.replacedAt)} by {entry.by}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      loading={busy === index}
                      disabled={sameLook(entry.look, looks.current)}
                      onClick={() => void chooseLook(index)}
                      aria-label={`Use the look of ${when(entry.replacedAt)}: ${lookWords(entry.look, cardName)}`}
                    >
                      Use this look
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {needReason && chosen !== null && (
              <TextAreaField
                label="Why is this change needed?"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                hint="A superadmin approves changes to the report-card layout. Choose the look again after writing the reason."
              />
            )}
          </>
        )}
        {error && <Alert variant="error">{error}</Alert>}
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
