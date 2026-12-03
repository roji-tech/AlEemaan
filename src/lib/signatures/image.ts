import sharp, { type Metadata } from "sharp";
import { sniffImageKind } from "@/lib/question-bank/images";

// What happens to a picture of a signature or stamp (task 0146). People photograph them on paper, so the paper is made transparent, judged against the paper's own shade (a phone photo
// is rarely pure white), and the empty margin is trimmed. Nothing sent is stored: the picture is decoded and drawn again as a PNG with no metadata.

export const SIGNATURE_MAX_INPUT_BYTES = 4 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;

export class SignatureRejectedError extends Error {
  readonly status: 400 | 413;
  constructor(message: string, status: 400 | 413 = 400) {
    super(message);
    this.name = "SignatureRejectedError";
    this.status = status;
  }
}
const NOT_A_PICTURE = "Use a JPEG, PNG or WebP picture.";
const UNREADABLE = "That picture could not be read. It may be damaged: save it again and try once more.";
const PLAIN_PAPER = "Sign or stamp on plain white paper and photograph it in good light.";

const OPEN = { limitInputPixels: MAX_PIXELS, failOn: "truncated" } as const;

export async function processSignature(input: Uint8Array, shape: "wide" | "square") {
  if (input.byteLength === 0) throw new SignatureRejectedError("The file is empty.");
  if (input.byteLength > SIGNATURE_MAX_INPUT_BYTES)
    throw new SignatureRejectedError("That file is too large. Use a picture under 4 MB.", 413);
  const kind = sniffImageKind(input);
  if (!kind) throw new SignatureRejectedError(NOT_A_PICTURE);
  const source = Buffer.from(input.buffer, input.byteOffset, input.byteLength);

  let pixels: Buffer;
  let width: number;
  let height: number;
  try {
    const meta: Metadata = await sharp(source, OPEN).metadata();
    if (meta.format !== kind || !meta.width || !meta.height || meta.width * meta.height > MAX_PIXELS || (meta.pages ?? 1) > 1)
      throw new Error("unusable");
    const drawn = await sharp(source, OPEN)
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({
        ...(shape === "wide" ? { width: 900, height: 450 } : { width: 600, height: 600 }),
        fit: "inside",
        withoutEnlargement: true,
      })
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });
    ({ width, height } = drawn.info);
    if (drawn.info.channels !== 3) throw new Error("unusable");
    pixels = drawn.data;
  } catch {
    throw new SignatureRejectedError(UNREADABLE);
  }

  // The lowest channel of a pixel: paper is high in all three, ink is low in at least one (blue and red stamps included).
  const count = width * height;
  const low = new Uint8Array(count);
  const seen = new Uint32Array(256);
  for (let i = 0; i < count; i++) {
    const value = Math.min(pixels[i * 3], pixels[i * 3 + 1], pixels[i * 3 + 2]);
    low[i] = value;
    seen[value]++;
  }
  // The paper's shade: the level only a tenth of the picture is brighter than.
  let paper = 255;
  for (let above = 0; paper > 0; paper--) {
    above += seen[paper];
    if (above >= count / 10) break;
  }
  if (paper < 140) throw new SignatureRejectedError(`That picture is too dark. ${PLAIN_PAPER}`);

  const clear = paper - 20;
  const solid = paper - 70;
  const out = Buffer.alloc(count * 4);
  let ink = 0;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let i = 0; i < count; i++) {
    const alpha = low[i] >= clear ? 0 : low[i] <= solid ? 255 : Math.round(((clear - low[i]) / (clear - solid)) * 255);
    out[i * 4] = pixels[i * 3];
    out[i * 4 + 1] = pixels[i * 3 + 1];
    out[i * 4 + 2] = pixels[i * 3 + 2];
    out[i * 4 + 3] = alpha;
    if (alpha < 128) continue;
    ink++;
    const x = i % width;
    const y = (i - x) / width;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (ink < Math.max(40, count * 0.001))
    throw new SignatureRejectedError(`No signature or stamp was found in that picture. ${PLAIN_PAPER}`);
  if (ink > count * 0.6) throw new SignatureRejectedError(`That picture is mostly dark. ${PLAIN_PAPER}`);

  const pad = 6;
  const box = { left: Math.max(0, left - pad), top: Math.max(0, top - pad), width: 0, height: 0 };
  box.width = Math.min(width, right + pad + 1) - box.left;
  box.height = Math.min(height, bottom + pad + 1) - box.top;
  const png = await sharp(out, { raw: { width, height, channels: 4 } })
    .extract(box)
    .png({ compressionLevel: 9 })
    .toBuffer();
  return { png: new Uint8Array(png), width: box.width, height: box.height };
}
