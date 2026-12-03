// Signature and stamp images on report cards (task 0146): the three kinds, the per-school settings, and the sizes. Pure: the browser and the server both read it.

export const SIGNATURE_KINDS = ["PRINCIPAL", "STAMP", "TEACHER"] as const;
export type SignatureKind = (typeof SIGNATURE_KINDS)[number];

export const SIZE_STEPS = 9;
export const DEFAULT_SIZE = 4;

export type SignatureSettings = { enabled: boolean; principal: number; stamp: number; teacher: number };
export const DEFAULT_SETTINGS: SignatureSettings = { enabled: true, principal: DEFAULT_SIZE, stamp: DEFAULT_SIZE, teacher: DEFAULT_SIZE };

const step = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= SIZE_STEPS ? value : DEFAULT_SIZE;

/// What a stored value means. A damaged row can only take the images away (`enabled` must be exactly `true` once a row exists).
export function readSettings(value: unknown): SignatureSettings {
  if (value === undefined) return DEFAULT_SETTINGS;
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { enabled: v.enabled === true, principal: step(v.principal), stamp: step(v.stamp), teacher: step(v.teacher) };
}

// Heights per step. Written out in full so the stylesheet holds them: the content-security policy allows no inline styles. A signature at step 4 is 40 px (about 11 mm on paper).
const SIGNATURE_HEIGHT = ["h-6", "h-7", "h-8", "h-10", "h-12", "h-14", "h-16", "h-20", "h-24"] as const;
const STAMP_HEIGHT = ["h-10", "h-12", "h-14", "h-16", "h-20", "h-24", "h-28", "h-32", "h-36"] as const;
const SIGNATURE_PIXELS = [24, 28, 32, 40, 48, 56, 64, 80, 96] as const;
const STAMP_PIXELS = [40, 48, 56, 64, 80, 96, 112, 128, 144] as const;

export const heightClass = (kind: SignatureKind, size: number) => (kind === "STAMP" ? STAMP_HEIGHT : SIGNATURE_HEIGHT)[step(size) - 1];
export const heightPixels = (kind: SignatureKind, size: number) => (kind === "STAMP" ? STAMP_PIXELS : SIGNATURE_PIXELS)[step(size) - 1];
export const heightMillimetres = (kind: SignatureKind, size: number) => Math.round(heightPixels(kind, size) * 0.2646);

/// One image as a card carries it.
export type CardSignature = { src: string; size: number };
export type CardSignatures = { principal: CardSignature | null; stamp: CardSignature | null; teacher: CardSignature | null };
