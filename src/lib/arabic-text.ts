import "@/lib/zod-csp";
import { z } from "zod";

// The Arabic form of a name (task 0138), CLIENT-SAFE: the one rule the forms, the routes and the bulk entry share for subjects, the subject catalogue, classes, arms, academic sessions,
// staff and pupils. It is optional, and written as it should print (a person's whole name in one value). It is not checked to be Arabic: the school writes what its card should carry.

export const ARABIC_TEXT_MAX = 120;
export const ARABIC_TEXT_LABEL = "Arabic name";
export const ARABIC_TEXT_HINT = "Optional. Printed on the Arabic report sheet.";

// Control characters, and the characters that force a text direction (they can make a line read differently from what is stored). The ordinary Arabic joiners and marks are allowed.
const FORBIDDEN = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

/// "" and null mean "none"; leaving the field out of a request leaves what is stored alone.
export const arabicText = z
  .string()
  .trim()
  .max(ARABIC_TEXT_MAX, `Use at most ${ARABIC_TEXT_MAX} characters.`)
  .refine((v) => !FORBIDDEN.test(v), "Take out the line breaks and hidden direction characters.")
  .transform((v) => (v === "" ? null : v))
  .nullable();
