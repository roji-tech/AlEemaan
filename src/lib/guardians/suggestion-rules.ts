import type { GuardianSuggestionStatus } from "@prisma/client";

// A class teacher's guardian suggestions (task 0194): the numbers and the words that both the server and the screens use. Pure, no database, safe for the browser.

/// A teacher may have this many suggestions waiting at once.
export const OPEN_SUGGESTIONS_PER_TEACHER = 20;
/// Suggestions one teacher may send, and guardian searches one teacher may make, in the limiter's five-minute window: far more than anyone does, and a stop for a script.
export const SUGGESTIONS_PER_WINDOW = 30;
export const SEARCHES_PER_WINDOW = 60;
/// The least a teacher types before the search answers, and the most it answers with. A teacher sees guardians by name, never a list.
export const SEARCH_MIN_LETTERS = 3;
export const SEARCH_SHOWN = 10;
export const NOTE_MAX = 300;
export const REASON_MAX = 500;

/// A phone number as a class teacher sees an existing guardian's: only the last 4 digits, "••• 2222". Null when there are not 4 digits to show.
export function phoneHint(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `••• ${digits.slice(-4)}` : null;
}

export const STATUS_LABELS: Record<GuardianSuggestionStatus, string> = {
  PENDING: "Waiting",
  APPROVED: "Approved",
  DECLINED: "Declined",
  WITHDRAWN: "Withdrawn",
};

// --- The shapes the screens read (what the suggestion routes answer) ---

type Relationship = "MOTHER" | "FATHER" | "GUARDIAN" | "OTHER";

export type SuggestionPupilView = {
  studentId: string;
  name: string;
  admissionNo: string;
  className: string | null;
  relationship: Relationship | null;
  relationshipNote: string | null;
};

export type SuggestionView = {
  id: string;
  status: GuardianSuggestionStatus;
  createdAt: string;
  decidedAt: string | null;
  decisionReason: string | null;
  note: string | null;
  branch: { id: string; name: string };
  requestedBy: string;
  decidedBy: string | null;
  /// An administrator sees the guardian whole. A class teacher sees an existing guardian's name and the last 4 digits of the phone only (`phone` is then "••• 2222").
  guardian: { id: string | null; name: string; phone: string | null; email: string | null; isNew: boolean; alsoGuardianOf: string[] };
  pupils: SuggestionPupilView[];
};
