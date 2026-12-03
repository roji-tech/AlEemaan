// The square a person chooses out of their picture (task 0144). Pure, so the browser's cropper is unit-tested without a browser.

/// What the browser sends: a square of this many pixels a side.
export const PHOTO_SEND_SIDE = 768;
/// The smallest picture worth using: shorter than this on either side is refused before anything is uploaded.
export const PHOTO_MIN_SIDE = 200;
export const PHOTO_MAX_ZOOM = 4;

export type Crop = { zoom: number; x: number; y: number };

const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

export const startCrop = (width: number, height: number): Crop => ({ zoom: 1, x: width / 2, y: height / 2 });

/// The crop kept inside the picture: the zoom within its limits, and the centre no closer to an edge than half the square.
export function clampCrop(width: number, height: number, crop: Crop): Crop {
  const zoom = within(crop.zoom, 1, PHOTO_MAX_ZOOM);
  const half = Math.min(width, height) / zoom / 2;
  return { zoom, x: within(crop.x, half, width - half), y: within(crop.y, half, height - half) };
}

/// The square of the picture, in its own pixels, that this crop shows.
export function cropSquare(width: number, height: number, crop: Crop): { sx: number; sy: number; size: number } {
  const kept = clampCrop(width, height, crop);
  const size = Math.min(width, height) / kept.zoom;
  return { sx: kept.x - size / 2, sy: kept.y - size / 2, size };
}
