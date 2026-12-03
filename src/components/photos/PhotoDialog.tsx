"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { CameraIcon } from "@/components/ui/icons";
import { PHOTO_MAX_ZOOM, PHOTO_MIN_SIDE, PHOTO_SEND_SIDE, clampCrop, cropSquare, startCrop, type Crop } from "@/lib/photos/crop";

// Choosing a photograph (task 0144): pick a file (or take one on a phone, or drop one on a computer), move and zoom it inside a square, save. The square is drawn on a canvas and only
// that square, a few hundred pixels a side, is sent, so a 12 MB phone picture uploads as about 100 KB. Works with a finger, a mouse and the keyboard.

const CANVAS = 640;
const CANT_OPEN = "That file can't be opened as a picture here. Choose a JPEG, PNG or WebP photo.";

type Loaded = { bitmap: ImageBitmap; width: number; height: number };

export function PhotoDialog({
  open,
  onClose,
  title,
  initials,
  current,
  saveLabel = "Save photo",
  onSave,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  initials: string;
  current: string | null;
  saveLabel?: string;
  /// Resolves to a message when it did not work; `null` when it did (the caller closes).
  onSave: (picture: Blob) => Promise<string | null>;
  onRemove?: () => Promise<string | null>;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description="A clear, front-facing picture of the face works best. Adding one is optional."
    >
      <Chooser initials={initials} current={current} saveLabel={saveLabel} onSave={onSave} onRemove={onRemove} onClose={onClose} />
    </Dialog>
  );
}

/// The dialog's content: mounted only while it is open, so every opening starts afresh.
function Chooser({
  initials,
  current,
  saveLabel,
  onSave,
  onRemove,
  onClose,
}: {
  initials: string;
  current: string | null;
  saveLabel: string;
  onSave: (picture: Blob) => Promise<string | null>;
  onRemove?: () => Promise<string | null>;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [asking, setAsking] = useState(false);
  const [over, setOver] = useState(false);
  // "Take a photo" only where there is likely a camera in the hand.
  const [touch] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches);

  useEffect(() => () => loaded?.bitmap.close(), [loaded]);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !loaded) return;
    const { sx, sy, size } = cropSquare(loaded.width, loaded.height, crop);
    context.clearRect(0, 0, CANVAS, CANVAS);
    context.drawImage(loaded.bitmap, sx, sy, size, size, 0, 0, CANVAS, CANVAS);
    // What falls outside the round avatar is dimmed.
    context.fillStyle = "rgba(0, 0, 0, 0.45)";
    context.beginPath();
    context.rect(0, 0, CANVAS, CANVAS);
    context.arc(CANVAS / 2, CANVAS / 2, CANVAS / 2 - 4, 0, Math.PI * 2, true);
    context.fill("evenodd");
    context.strokeStyle = "rgba(255, 255, 255, 0.9)";
    context.lineWidth = 3;
    context.beginPath();
    context.arc(CANVAS / 2, CANVAS / 2, CANVAS / 2 - 4, 0, Math.PI * 2);
    context.stroke();
  }, [loaded, crop]);

  async function take(file: File | undefined) {
    if (!file) return;
    setError(null);
    setAsking(false);
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (Math.min(bitmap.width, bitmap.height) < PHOTO_MIN_SIDE) {
        bitmap.close();
        return setError(`That picture is too small. Use one at least ${PHOTO_MIN_SIDE} by ${PHOTO_MIN_SIDE} pixels.`);
      }
      setLoaded({ bitmap, width: bitmap.width, height: bitmap.height });
      setCrop(startCrop(bitmap.width, bitmap.height));
    } catch {
      setError(CANT_OPEN);
    }
  }
  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    void take(event.target.files?.[0]);
    event.target.value = ""; // the same file can be chosen again
  };

  const move = useCallback(
    (dx: number, dy: number) => loaded && setCrop((c) => clampCrop(loaded.width, loaded.height, { ...c, x: c.x + dx, y: c.y + dy })),
    [loaded],
  );
  const zoom = (value: number) => loaded && setCrop((c) => clampCrop(loaded.width, loaded.height, { ...c, zoom: value }));

  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY };
  };
  const dragged = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current || !loaded) return;
    // A finger's movement on screen, as pixels of the picture: dragging the picture right shows what is to its left.
    const scale = cropSquare(loaded.width, loaded.height, crop).size / event.currentTarget.getBoundingClientRect().width;
    move((drag.current.x - event.clientX) * scale, (drag.current.y - event.clientY) * scale);
    drag.current = { x: event.clientX, y: event.clientY };
  };
  const up = () => (drag.current = null);
  const key = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!loaded) return;
    const step = cropSquare(loaded.width, loaded.height, crop).size * 0.05;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[event.key]) move(...moves[event.key]);
    else if (event.key === "+" || event.key === "=") zoom(crop.zoom + 0.1);
    else if (event.key === "-") zoom(crop.zoom - 0.1);
    else return;
    event.preventDefault();
  };

  async function save() {
    if (!loaded || busy) return;
    setBusy("save");
    setError(null);
    const { sx, sy, size } = cropSquare(loaded.width, loaded.height, crop);
    const side = Math.max(PHOTO_MIN_SIDE, Math.min(PHOTO_SEND_SIDE, Math.round(size)));
    const out = document.createElement("canvas");
    out.width = side;
    out.height = side;
    const context = out.getContext("2d")!;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, side, side);
    context.drawImage(loaded.bitmap, sx, sy, size, size, 0, 0, side, side);
    const blob = await new Promise<Blob | null>((done) => out.toBlob(done, "image/jpeg", 0.9));
    const problem = blob ? await onSave(blob) : CANT_OPEN;
    setBusy(null);
    if (problem) setError(problem);
  }

  async function remove() {
    if (!onRemove || busy) return;
    setBusy("remove");
    setError(null);
    const problem = await onRemove();
    setBusy(null);
    if (problem) setError(problem);
  }

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void take(event.dataTransfer.files?.[0]);
  };

  return (
    <div
      className="space-y-4"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      {error && <Alert variant="error">{error}</Alert>}
      <input
        ref={files}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={picked}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="user"
        onChange={picked}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />

      {loaded ? (
        <div className="space-y-3">
          <canvas
            ref={canvas}
            width={CANVAS}
            height={CANVAS}
            role="application"
            tabIndex={0}
            aria-label="Position the photo. Drag it, or use the arrow keys to move and plus and minus to zoom."
            onPointerDown={down}
            onPointerMove={dragged}
            onPointerUp={up}
            onPointerCancel={up}
            onKeyDown={key}
            className="mx-auto block aspect-square w-full max-w-72 cursor-grab touch-none rounded-2xl bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
          />
          <label className="mx-auto flex max-w-72 items-center gap-3 text-sm font-semibold text-fg-2">
            Zoom
            <input
              type="range"
              min={1}
              max={PHOTO_MAX_ZOOM}
              step={0.01}
              value={crop.zoom}
              onChange={(e) => zoom(Number(e.target.value))}
              className="h-11 w-full accent-brand-strong"
            />
          </label>
        </div>
      ) : (
        <div
          className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center ${over ? "border-ring bg-surface-2" : "border-line-strong"}`}
        >
          <Avatar initials={initials} src={current} size="xl" />
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => files.current?.click()} data-initial-focus>
              {current ? "Choose a new photo" : "Choose a photo"}
            </Button>
            {touch && (
              <Button variant="secondary" onClick={() => camera.current?.click()}>
                <CameraIcon aria-hidden="true" className="h-4 w-4" />
                Take a photo
              </Button>
            )}
          </div>
          <p className="text-xs text-fg-muted">JPEG, PNG or WebP.{touch ? "" : " You can also drop a file here."}</p>
        </div>
      )}

      {asking ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-warn-line bg-surface-2 p-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm font-semibold text-fg">Remove this photo?</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={busy !== null}>
              Keep it
            </Button>
            <Button variant="danger" onClick={() => void remove()} loading={busy === "remove"}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
          {!loaded && current && onRemove && (
            <Button variant="danger" className="sm:mr-auto" onClick={() => setAsking(true)}>
              Remove photo
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy !== null}>
            Cancel
          </Button>
          {loaded && (
            <>
              <Button variant="secondary" onClick={() => files.current?.click()} disabled={busy !== null}>
                Choose another
              </Button>
              <Button onClick={() => void save()} loading={busy === "save"}>
                {saveLabel}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
