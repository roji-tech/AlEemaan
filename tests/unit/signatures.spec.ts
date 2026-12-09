import { test, expect } from "@playwright/test";
import sharp from "sharp";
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
    principal: 9,
    stamp: 4,
    teacher: 4,
    stampPosition: "AUTO",
  });
  // Task 0171: the stamp has its own switch. A row from before it existed keeps its stamp; a stored `false` takes it away; so does a value that is not a boolean.
  expect(readSettings({ enabled: true }).stampEnabled).toBe(true);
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
