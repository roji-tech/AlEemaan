import sharp, { type Metadata } from "sharp";
import { sniffImageKind } from "@/lib/question-bank/images";

// What happens to a person's photograph between the upload and storage (task 0144). Nothing the person sent is stored: it is judged by its first bytes (JPEG, PNG or WebP), its size
// read before decoding, then drawn again as a square JPEG with no metadata at all (a phone writes where a picture was taken), plus a small copy for lists.

/// A browser sends a cropped picture of about 100 KB; the host refuses request bodies over 4.5 MB, so this stays under it.
export const PHOTO_MAX_INPUT_BYTES = 4 * 1024 * 1024;
export const PHOTO_MAX_PIXELS = 40_000_000;
export const PHOTO_SIDE = 512;
export const PHOTO_SMALL_SIDE = 128;
const MIN_SIDE = 96;

export class PhotoRejectedError extends Error {
  readonly status: 400 | 413;
  constructor(message: string, status: 400 | 413 = 400) {
    super(message);
    this.name = "PhotoRejectedError";
    this.status = status;
  }
}
const NOT_A_PHOTO = "Use a JPEG, PNG or WebP photograph.";
const UNREADABLE = "That picture could not be read. It may be damaged: save it again and try once more.";

const OPEN = { limitInputPixels: PHOTO_MAX_PIXELS, failOn: "truncated" } as const;

export async function processPhoto(input: Uint8Array): Promise<{ full: Uint8Array; small: Uint8Array }> {
  if (input.byteLength === 0) throw new PhotoRejectedError("The file is empty.");
  if (input.byteLength > PHOTO_MAX_INPUT_BYTES) throw new PhotoRejectedError("That file is too large. Use a picture under 4 MB.", 413);
  const kind = sniffImageKind(input);
  if (!kind) throw new PhotoRejectedError(NOT_A_PHOTO);
  const source = Buffer.from(input.buffer, input.byteOffset, input.byteLength);

  let meta: Metadata;
  try {
    meta = await sharp(source, OPEN).metadata();
  } catch {
    throw new PhotoRejectedError(UNREADABLE);
  }
  if (meta.format !== kind || !meta.width || !meta.height) throw new PhotoRejectedError(UNREADABLE);
  if (meta.width * meta.height > PHOTO_MAX_PIXELS)
    throw new PhotoRejectedError("That picture has too many pixels. Reduce it and try again.");
  if ((meta.pages ?? 1) > 1) throw new PhotoRejectedError("Use a still picture, not an animation.");
  if (Math.min(meta.width, meta.height) < MIN_SIDE)
    throw new PhotoRejectedError(`That picture is too small. Use one at least ${MIN_SIDE} by ${MIN_SIDE} pixels.`);

  const square = (side: number, quality: number) =>
    sharp(source, OPEN)
      .rotate() // apply the camera's orientation to the pixels; the tag is not written back
      .resize({ width: side, height: side, fit: "cover", position: "centre" })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality, progressive: true })
      .toBuffer();
  try {
    const [full, small] = await Promise.all([square(PHOTO_SIDE, 82), square(PHOTO_SMALL_SIDE, 78)]);
    return { full: new Uint8Array(full), small: new Uint8Array(small) };
  } catch {
    throw new PhotoRejectedError(UNREADABLE);
  }
}
