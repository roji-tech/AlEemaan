"use client";

import { useRef, useState } from "react";
import { GENERIC_ERROR, NETWORK_ERROR, SESSION_ENDED, sendForm, sendJson, type Reply } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toaster";

// One place a signature or stamp is kept (task 0146): what is there now on white paper, and the way to upload, replace or remove it.

const said = (reply: Reply) =>
  reply.code === "NETWORK" ? NETWORK_ERROR : reply.status === 401 ? SESSION_ENDED : (reply.message ?? GENERIC_ERROR);

/// A phone's photograph is often larger than a request may be, so it is made smaller here first. A file the browser cannot draw is sent as it is, and the server judges it.
async function smaller(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), "image/jpeg", 0.92));
  } catch {
    return file;
  }
}

export function SignatureSlot({
  title,
  hint,
  src,
  fallback = null,
  endpoint,
  canUpload = true,
  onChanged,
}: {
  title: string;
  hint: string;
  src: string | null;
  /// What is printed while nothing is uploaded, if anything is: shown, marked as the default, and not removable.
  fallback?: string | null;
  /// POST sets the picture, DELETE removes it.
  endpoint: string;
  canUpload?: boolean;
  onChanged: (src: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const what = title.toLowerCase();

  async function send(file: File) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", await smaller(file), "signature.jpg");
    const reply = await sendForm(endpoint, form);
    setBusy(false);
    if (!reply.ok) return setError(said(reply));
    onChanged(String(reply.data!.src));
    notify({ variant: "success", text: `${title} saved.` });
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const reply = await sendJson(endpoint, "DELETE");
    setBusy(false);
    setAsking(false);
    if (!reply.ok) return setError(said(reply));
    onChanged(null);
    notify({ variant: "success", text: `${title} removed.` });
  }

  return (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line p-4">
      <p className="text-sm font-semibold text-fg">{title}</p>
      <p className="text-xs leading-relaxed text-fg-muted">{hint}</p>
      <div className="relative mt-auto flex h-24 items-center justify-center rounded-xl border border-line bg-white p-2">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data: address
          <img src={src} alt={`The uploaded ${what}`} className="max-h-full max-w-full object-contain" />
        ) : fallback ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a data: address */}
            <img src={fallback} alt={`The default ${what}`} className="max-h-full max-w-full object-contain" />
            <span className="absolute right-2 top-1 text-xs font-semibold text-neutral-600">Default</span>
          </>
        ) : (
          <span className="text-sm text-neutral-600">None uploaded</span>
        )}
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label={`Picture file: ${title}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void send(file);
        }}
      />
      <div className="flex flex-wrap gap-2">
        {asking ? (
          <>
            <Button variant="danger" onClick={() => void remove()} loading={busy}>
              Yes, remove the {what}
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
              Keep it
            </Button>
          </>
        ) : (
          <>
            {canUpload && (
              <Button variant="secondary" onClick={() => input.current?.click()} loading={busy}>
                {src ? "Replace" : "Upload"} <span className="sr-only">the {what}</span>
              </Button>
            )}
            {src && (
              <Button variant="ghost" onClick={() => setAsking(true)} disabled={busy}>
                Remove <span className="sr-only">the {what}</span>
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
