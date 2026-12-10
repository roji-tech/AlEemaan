// Signature and stamp images on report cards (task 0146): the three kinds, the per-school settings, and the sizes. Pure: the browser and the server both read it.

export const SIGNATURE_KINDS = ["PRINCIPAL", "STAMP", "TEACHER"] as const;
export type SignatureKind = (typeof SIGNATURE_KINDS)[number];

export const SIZE_STEPS = 9;
export const DEFAULT_SIZE = 4;

/// Where the stamp lies along the bottom of a card (task 0171). It is laid over the foot of the comments, so it takes no room and never makes the card longer. AUTO, what a school that never chose
/// gets, puts it over the headmaster's or principal's own box (the middle of a nursery or primary card, the right of a secondary one), where it stood before. The other five are the
/// administrator's choice, for every card of the school, and are spaced equally along the card (maintainer, 2026-12-09: "from 3 positions to 5, with equal spaces between them"): the stamp's
/// left edge stands at 0, 1/4, 1/2, 3/4 and all of the free room, so the gap between neighbouring positions is the same.
export const STAMP_POSITIONS = ["AUTO", "LEFT", "LEFT_MIDDLE", "MIDDLE", "RIGHT_MIDDLE", "RIGHT"] as const;
export type StampPosition = (typeof STAMP_POSITIONS)[number];
export const DEFAULT_STAMP_POSITION: StampPosition = "AUTO";

export type SignatureSettings = {
  enabled: boolean;
  /// Whether the school's stamp is printed (task 0171). Apart from `enabled`: the signatures can print without the stamp, and the stamp can be kept uploaded while it is off.
  stampEnabled: boolean;
  /// Whether an administrator's preview of results that are not published yet carries the stamp too (task 0181). Off unless asked for.
  stampOnPreview: boolean;
  principal: number;
  stamp: number;
  teacher: number;
  stampPosition: StampPosition;
};
export const DEFAULT_SETTINGS: SignatureSettings = {
  enabled: true,
  stampEnabled: true,
  stampOnPreview: false,
  principal: DEFAULT_SIZE,
  stamp: DEFAULT_SIZE,
  teacher: DEFAULT_SIZE,
  stampPosition: DEFAULT_STAMP_POSITION,
};

const position = (value: unknown): StampPosition => STAMP_POSITIONS.find((p) => p === value) ?? DEFAULT_STAMP_POSITION;

const step = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= SIZE_STEPS ? value : DEFAULT_SIZE;

/// What a stored value means. A damaged row can only take the images away (`enabled` must be exactly `true` once a row exists).
export function readSettings(value: unknown): SignatureSettings {
  if (value === undefined) return DEFAULT_SETTINGS;
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    enabled: v.enabled === true,
    // A row saved before the switch existed has no such key and keeps its stamp; any other value than `true` (a damaged row) takes it away.
    stampEnabled: v.stampEnabled === undefined ? true : v.stampEnabled === true,
    stampOnPreview: v.stampOnPreview === true,
    principal: step(v.principal),
    stamp: step(v.stamp),
    teacher: step(v.teacher),
    stampPosition: position(v.stampPosition),
  };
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
export type CardSignatures = {
  principal: CardSignature | null;
  stamp: CardSignature | null;
  teacher: CardSignature | null;
  /// Where the stamp lies along the foot of the card; a card from before the setting existed has none, which means the default.
  stampPosition?: StampPosition;
};
