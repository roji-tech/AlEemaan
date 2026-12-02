import type { BulkColumn } from "./types";
import { ARABIC_TEXT_LABEL, arabicText } from "@/lib/arabic-text";
import "@/lib/zod-csp";
import { z } from "zod";
import { staffEmail, staffPhone } from "@/lib/academics/staff-rules";

// Field rules the bulk kinds share (task 0084), client-safe. An empty cell means "not given" for an optional column.

/// The optional Arabic name column (task 0138), shared by the kinds that store one: subjects, the catalogue, classes, pupils and staff. A header "arabicText" or "Arabic name" is read.
export const arabicTextColumn: BulkColumn = {
  key: "arabicText",
  label: ARABIC_TEXT_LABEL,
  aliases: ["arabictext", "arabicname"],
  required: false,
  help: "The name in Arabic, as it should print; may be left empty",
};
export const optionalArabicText = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), arabicText.optional());

export const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
/// Excel keeps a phone typed as 08031234567 as a NUMBER and drops the zero: ten digits that do not start with 0 get it back.
export const phoneText = (v: unknown) => {
  const t = blankToUndefined(v);
  return typeof t === "string" && /^[1-9]\d{9}$/.test(t.trim()) ? `0${t.trim()}` : t;
};
export const optionalPhone = z.preprocess(phoneText, staffPhone.optional());
export const optionalEmail = z.preprocess(blankToUndefined, staffEmail.optional());
export const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max, `Use at most ${max} characters.`).optional());
export const letters = (v: string) => v.toLowerCase().replace(/[^a-z]/g, "");
/// M / Male / Boy and F / Female / Girl, in any capitals; an empty cell is "not given". Anything else is left as it is, so the rule refuses it. Pupils and staff share it.
export const toGender = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  const g = letters(v);
  if (["m", "male", "boy", "man"].includes(g)) return "MALE";
  if (["f", "female", "girl", "woman"].includes(g)) return "FEMALE";
  return v.trim() === "" ? undefined : v;
};

/// A cell that holds a short list ("A, B, C"): commas, semicolons, bars and new lines separate; empty pieces are dropped; the same item twice (without regard to capitals) is kept once and
/// reported by `repeatedItems`. A value that is not text is left for the rule to refuse.
export const listItems = (v: unknown): unknown =>
  typeof v === "string"
    ? v
        .split(/[,;|\n]+/)
        .map((p) => p.trim())
        .filter((p) => p !== "")
    : v;
export const repeatedItems = (items: readonly string[]): string[] => {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const item of items) {
    const key = item.toLowerCase();
    if (seen.has(key)) twice.add(item);
    seen.add(key);
  }
  return [...twice];
};
