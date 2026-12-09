import sharp, { type Metadata } from "sharp";
import { sniffImageKind } from "@/lib/question-bank/images";

// What happens to a picture of a signature or stamp (task 0146, improved in 0170). People photograph them on paper, so the paper is made transparent, judged against the paper's own shade where
// it is (a phone photo is rarely pure white, and one side is often darker), whatever lies beyond the paper is left out (the desk, a table edge), dust is dropped, and the empty margin is trimmed.
// Nothing sent is stored: the picture is decoded and drawn again as a PNG with no metadata.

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
// The ink is found at twice the size the picture is kept at, so a stamp photographed whole keeps its detail; only the trimmed result is made smaller.
const WORKING = { wide: [1800, 900], square: [1200, 1200] } as const;
const KEPT = { wide: [900, 450], square: [600, 600] } as const;

/// The paper's shade at every pixel, so a photograph lit from one side (or shadowed by a hand) still reads as paper. The picture is cut into blocks, and each block's shade is the level only a sixth of
/// its pixels are brighter than: ink is a small part of any block, so that level is paper. It never strays far from the overall shade, so a block full of ink does not become "paper".
function paperShade(low: Uint8Array, width: number, height: number, overall: number): Float32Array {
  const block = Math.max(16, Math.round(Math.max(width, height) / 12));
  const columns = Math.ceil(width / block);
  const rows = Math.ceil(height / block);
  const grid = new Float32Array(columns * rows);
  const histogram = new Uint32Array(256);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      histogram.fill(0);
      const endX = Math.min(width, (column + 1) * block);
      const endY = Math.min(height, (row + 1) * block);
      let n = 0;
      for (let y = row * block; y < endY; y++) for (let x = column * block; x < endX; x++, n++) histogram[low[y * width + x]]++;
      let level = 255;
      for (let above = 0; level > 0; level--) {
        above += histogram[level];
        if (above >= n / 6) break;
      }
      grid[row * columns + column] = Math.min(overall + 12, Math.max(overall - 40, level));
    }
  }
  // Between the block centres the shade is blended, so there are no steps.
  const shade = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const fy = Math.min(rows - 1, Math.max(0, (y + 0.5) / block - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(rows - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(columns - 1, Math.max(0, (x + 0.5) / block - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(columns - 1, x0 + 1);
      const tx = fx - x0;
      const upper = grid[y0 * columns + x0] * (1 - tx) + grid[y0 * columns + x1] * tx;
      const lower = grid[y1 * columns + x0] * (1 - tx) + grid[y1 * columns + x1] * tx;
      shade[y * width + x] = upper * (1 - ty) + lower * ty;
    }
  }
  return shade;
}

/// The pixels whose whole neighbourhood (a square of `2 * radius + 1`) is ink. Only broad shapes have any; lines have none. Outside the picture counts as ink, so a strip along the edge is broad.
function broadParts(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const span = 2 * radius + 1;
  const across = new Uint8Array(width * height);
  const prefix = new Int32Array(Math.max(width, height) + 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) prefix[x + 1] = prefix[x] + mask[y * width + x];
    for (let x = 0; x < width; x++) {
      const from = Math.max(0, x - radius);
      const to = Math.min(width - 1, x + radius);
      const outside = span - (to - from + 1);
      across[y * width + x] = prefix[to + 1] - prefix[from] + outside === span ? 1 : 0;
    }
  }
  const broad = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) prefix[y + 1] = prefix[y] + across[y * width + x];
    for (let y = 0; y < height; y++) {
      const from = Math.max(0, y - radius);
      const to = Math.min(height - 1, y + radius);
      const outside = span - (to - from + 1);
      broad[y * width + x] = prefix[to + 1] - prefix[from] + outside === span ? 1 : 0;
    }
  }
  return broad;
}

/// The marks that are not the signature or stamp: specks of dust, and what lies beyond the paper. A desk or table edge in the photograph is a broad dark shape that reaches the picture's border; a
/// stamp or a signature is lines, which are never broad. Each connected group of marks is judged as a whole, and a two-pixel margin around the dropped ones goes with them.
function notInk(mask: Uint8Array, width: number, height: number): Uint8Array {
  const count = width * height;
  const broad = broadParts(mask, width, height, Math.max(4, Math.round(Math.max(width, height) / 100)));
  const label = new Int32Array(count);
  const stack = new Int32Array(count);
  const dropGroup: number[] = [0];
  const speck = Math.max(6, Math.round(count / 100_000));
  let groups = 0;
  for (let start = 0; start < count; start++) {
    if (!mask[start] || label[start]) continue;
    groups++;
    let top = 0;
    stack[top++] = start;
    label[start] = groups;
    let area = 0;
    let broadArea = 0;
    let touchesBorder = false;
    while (top > 0) {
      const at = stack[--top];
      area++;
      broadArea += broad[at];
      const x = at % width;
      const y = (at - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesBorder = true;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const neighbour = ny * width + nx;
          if (mask[neighbour] && !label[neighbour]) {
            label[neighbour] = groups;
            stack[top++] = neighbour;
          }
        }
      }
    }
    dropGroup.push(area < speck || (touchesBorder && broadArea >= 30) || area > count * 0.25 ? 1 : 0);
  }
  let dropped = new Uint8Array(count);
  for (let at = 0; at < count; at++) if (label[at] && dropGroup[label[at]]) dropped[at] = 1;
  for (let pass = 0; pass < 2; pass++) {
    const wider = new Uint8Array(count);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = y * width + x;
        wider[at] =
          dropped[at] ||
          (x > 0 && dropped[at - 1]) ||
          (x < width - 1 && dropped[at + 1]) ||
          (y > 0 && dropped[at - width]) ||
          (y < height - 1 && dropped[at + width])
            ? 1
            : 0;
      }
    }
    dropped = wider;
  }
  return dropped;
}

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
        ...(shape === "wide"
          ? { width: WORKING.wide[0], height: WORKING.wide[1] }
          : { width: WORKING.square[0], height: WORKING.square[1] }),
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
  // The paper's shade: the level only a tenth of the picture is brighter than. Beyond that, the shade is judged where the paper is.
  let paper = 255;
  for (let above = 0; paper > 0; paper--) {
    above += seen[paper];
    if (above >= count / 10) break;
  }
  if (paper < 140) throw new SignatureRejectedError(`That picture is too dark. ${PLAIN_PAPER}`);
  const shade = paperShade(low, width, height, paper);

  // The paper's own colour, taken back out of the soft edges of the ink so that no grey fringe is left around a blue stamp.
  const sum = [0, 0, 0];
  let bare = 0;
  for (let i = 0; i < count; i++) {
    if (low[i] < shade[i] - 8) continue;
    sum[0] += pixels[i * 3];
    sum[1] += pixels[i * 3 + 1];
    sum[2] += pixels[i * 3 + 2];
    bare++;
  }
  const paperColour = bare > 0 ? sum.map((total) => total / bare) : [255, 255, 255];

  const strength = new Uint8Array(count);
  const mask = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const clear = shade[i] - 22;
    const solid = shade[i] - 72;
    const alpha = low[i] >= clear ? 0 : low[i] <= solid ? 255 : Math.round(((clear - low[i]) / (clear - solid)) * 255);
    strength[i] = alpha;
    mask[i] = alpha >= 64 ? 1 : 0;
  }
  const dropped = notInk(mask, width, height);

  const out = Buffer.alloc(count * 4);
  let ink = 0;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let i = 0; i < count; i++) {
    const alpha = dropped[i] ? 0 : strength[i];
    const share = alpha / 255;
    for (let channel = 0; channel < 3; channel++) {
      let value = pixels[i * 3 + channel];
      if (share >= 0.25) {
        const behind = paperColour[channel] * (shade[i] / paper);
        value = Math.min(255, Math.max(0, (value - behind * (1 - share)) / share));
      }
      out[i * 4 + channel] = Math.round(value);
    }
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
  const kept = shape === "wide" ? KEPT.wide : KEPT.square;
  const trimmed = await sharp(out, { raw: { width, height, channels: 4 } })
    .extract(box)
    .resize({ width: kept[0], height: kept[1], fit: "inside", withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer({ resolveWithObject: true });
  return { png: new Uint8Array(trimmed.data), width: trimmed.info.width, height: trimmed.info.height };
}
