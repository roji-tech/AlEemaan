import { z } from "zod";
import type { GuardianRelationship } from "@prisma/client";

// What "Other" is, in words (task 0189 D3): "Uncle", "Grandmother". Pure rules, shared by every route that takes a relationship.

export const NOTE_MAX = 60;
export const NOTE_MIN = 2;

/// The note as a request may carry it: a few words, or null to clear it.
export const relationshipNoteField = z
  .string()
  .trim()
  .min(NOTE_MIN, "Say the relationship in a few words.")
  .max(NOTE_MAX, `At most ${NOTE_MAX} characters.`)
  .nullable()
  .optional();

/// The note to store: only "Other" has one. Any other relationship, or none, has no note, so changing the relationship never leaves a stale word behind.
export const noteFor = (relationship: GuardianRelationship | null | undefined, note: string | null | undefined): string | null =>
  relationship === "OTHER" ? note?.trim() || null : null;
