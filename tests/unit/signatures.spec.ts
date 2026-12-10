import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { DEFAULT_STAMP_DATA_URI } from "../../src/lib/signatures/default-stamp";
import { processSignature, SignatureRejectedError } from "../../src/lib/signatures/image";
import { DEFAULT_SETTINGS, heightClass, readSettings } from "../../src/lib/signatures/rules";

// Task 0146: the paper behind a signature is made transparent and the margin trimmed; a picture with nothing to use is refused.

/// A "photograph": paper of one shade with a dark bar of ink in it.
const onPaper = async (paper: string, ink = "#1a237e") =>
  sharp({ create: { width: 600, height: 300, channels: 3, background: paper } })
    .composite([{ input: { create: { width: 200, height: 30, channels: 3, background: ink } }, left: 150, top: 100 }])
    .jpeg({ quality: 95 })
    .toBuffer();

const pixels = async (png: Uint8Array) => sharp(png).raw().toBuffer({ resolveWithObject: true });

test("paper becomes transparent and the empty margin is trimmed, white or grey paper alike", async () => {
  for (const paper of ["#ffffff", "#c9c6c0"]) {
    const result = await processSignature(await onPaper(paper), "wide");
    expect(result.width, paper).toBeGreaterThanOrEqual(200);
    expect(result.width, paper).toBeLessThan(230);
    expect(result.height, paper).toBeLessThan(60);
    const { data, info } = await pixels(result.png);
    expect(info.channels).toBe(4);
    expect(data[3], `${paper}: a corner is paper`).toBe(0);
    const middle = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * 4;
    expect(data[middle + 3], `${paper}: the middle is ink`).toBe(255);
  }
});

/// A stamp ring drawn as a picture of its own (blue ink, `stroke` pixels thick).
const ring = (size: number, stroke: number) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - stroke}" fill="none" stroke="#2b4a9a" stroke-width="${stroke}"/></svg>`,
  );

const opaqueAt = (data: Buffer, width: number, x: number, y: number) => data[(y * width + x) * 4 + 3];

// Task 0170: the maintainer's own photograph of the principal's stamp kept the desk it lay on, so nothing was trimmed.
test("what lies beyond the paper (a desk along two edges) is left out, and the stamp is trimmed to its own size", async () => {
  const photo = await sharp({ create: { width: 720, height: 1000, channels: 3, background: "#cfd3d6" } })
    .composite([
      { input: ring(300, 6), left: 200, top: 300 },
      { input: { create: { width: 40, height: 1000, channels: 3, background: "#4a3426" } }, left: 680, top: 0 },
      { input: { create: { width: 720, height: 60, channels: 3, background: "#4a3426" } }, left: 0, top: 940 },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();
  const result = await processSignature(photo, "square");
  expect(result.width).toBeGreaterThanOrEqual(290);
  expect(result.width).toBeLessThan(330);
  expect(result.height).toBeGreaterThanOrEqual(290);
  expect(result.height).toBeLessThan(330);
  const { data, info } = await pixels(result.png);
  expect(opaqueAt(data, info.width, 2, 2), "a corner is paper").toBe(0);
  let blue = 0;
  for (let i = 0; i < info.width * info.height; i++) if (data[i * 4 + 3] === 255 && data[i * 4 + 2] > data[i * 4] + 40) blue++;
  expect(blue, "the ink keeps its own colour").toBeGreaterThan(500);
});

test("paper lit from one side is paper all over", async () => {
  const gradient = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#ececec"/><stop offset="1" stop-color="#b6b6b6"/></linearGradient></defs><rect width="800" height="400" fill="url(#g)"/></svg>',
  );
  const photo = await sharp(gradient)
    .composite([{ input: { create: { width: 200, height: 30, channels: 3, background: "#1a237e" } }, left: 520, top: 180 }])
    .jpeg({ quality: 95 })
    .toBuffer();
  const result = await processSignature(photo, "wide");
  expect(result.width).toBeLessThan(230);
  expect(result.height).toBeLessThan(60);
});

test("dust on the paper does not widen the trim; a stamp that fills the picture to its edges is kept", async () => {
  const specks = ["#555555", "#666666", "#444444"].map((background, i) => ({
    input: { create: { width: 2, height: 2, channels: 3 as const, background } },
    left: [30, 560, 300][i],
    top: [20, 270, 280][i],
  }));
  const dusty = await sharp({ create: { width: 600, height: 300, channels: 3, background: "#ffffff" } })
    .composite([{ input: { create: { width: 200, height: 30, channels: 3, background: "#1a237e" } }, left: 150, top: 100 }, ...specks])
    .png()
    .toBuffer();
  const trimmed = await processSignature(dusty, "wide");
  expect(trimmed.width).toBeLessThan(230);

  const tight = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#ffffff" } })
    .composite([{ input: ring(400, 6), left: 0, top: 0 }])
    .png()
    .toBuffer();
  const kept = await processSignature(tight, "square");
  expect(kept.width).toBeGreaterThanOrEqual(380);
});

test("a big photograph is trimmed at full detail, then kept at the stored size", async () => {
  const photo = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: "#ffffff" } })
    .composite([{ input: ring(1400, 12), left: 100, top: 100 }])
    .jpeg({ quality: 90 })
    .toBuffer();
  const result = await processSignature(photo, "square");
  expect(result.width).toBeLessThanOrEqual(600);
  expect(result.width).toBeGreaterThan(540);
});

test("a blank page, a dark picture and a file that is no picture are refused", async () => {
  const flat = (background: string) =>
    sharp({ create: { width: 400, height: 200, channels: 3, background } })
      .jpeg()
      .toBuffer();
  for (const bytes of [await flat("#ffffff"), await flat("#222222"), new TextEncoder().encode("<svg/>"), new Uint8Array()])
    await expect(processSignature(bytes, "wide")).rejects.toBeInstanceOf(SignatureRejectedError);
});

test("settings: the defaults without a row; a damaged row can only take the images away; sizes keep to the nine steps", () => {
  expect(readSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  expect(readSettings("yes")).toMatchObject({ enabled: false });
  expect(readSettings({ enabled: true, principal: 9, stamp: 0, teacher: 2.5 })).toEqual({
    enabled: true,
    stampEnabled: true,
    stampOnPreview: false,
    principal: 9,
    stamp: 4,
    teacher: 4,
    stampPosition: "AUTO",
  });
  // Task 0171: the stamp has its own switch. A row from before it existed keeps its stamp; a stored `false` takes it away; so does a value that is not a boolean.
  expect(readSettings({ enabled: true }).stampEnabled).toBe(true);
  // Task 0181: the stamp goes on previews only where the school said so.
  expect([readSettings({ enabled: true }).stampOnPreview, readSettings({ enabled: true, stampOnPreview: "true" }).stampOnPreview]).toEqual([
    false,
    false,
  ]);
  expect(readSettings({ enabled: true, stampOnPreview: true }).stampOnPreview).toBe(true);
  expect(readSettings({ enabled: true, stampEnabled: false }).stampEnabled).toBe(false);
  for (const bad of ["true", 1, null]) expect(readSettings({ enabled: true, stampEnabled: bad }).stampEnabled, String(bad)).toBe(false);
  // Task 0171: where the stamp lies is one of five equally spaced places, or automatic; anything else is the default (automatic), and a stored choice is kept.
  for (const place of ["LEFT", "LEFT_MIDDLE", "MIDDLE", "RIGHT_MIDDLE", "RIGHT"])
    expect(readSettings({ enabled: true, stampPosition: place }).stampPosition, place).toBe(place);
  for (const bad of ["left", "CENTRE", "MIDDLE_LEFT", 2, null, {}])
    expect(readSettings({ enabled: true, stampPosition: bad }).stampPosition, String(bad)).toBe("AUTO");
  expect(heightClass("PRINCIPAL", 4)).toBe("h-10");
  expect(heightClass("STAMP", 99)).toBe(heightClass("STAMP", 4));
});

// Task 0178: the stamp every branch without a stamp of its own prints.
test("the default stamp is a small PNG of the right size, transparent around the ring and opaque in the ink", async () => {
  expect(DEFAULT_STAMP_DATA_URI.startsWith("data:image/png;base64,")).toBe(true);
  const bytes = Buffer.from(DEFAULT_STAMP_DATA_URI.slice("data:image/png;base64,".length), "base64");
  expect(bytes.length).toBeLessThan(60 * 1024);
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([339, 340]);
  const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
  expect([alphaAt(0, 0), alphaAt(338, 0), alphaAt(0, 339), alphaAt(338, 339)]).toEqual([0, 0, 0, 0]); // the paper is not printed
  let ink = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 200) ink += 1;
  expect(ink).toBeGreaterThan(2000); // and the ring and its words are
});
