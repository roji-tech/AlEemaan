// The shapes the guardian screens read (task 0113 D9, D10), as the guardian API answers them, and the words they show. Client-safe.

import type { CodeStatus } from "@/lib/portal/code-term";

export type Relationship = "MOTHER" | "FATHER" | "GUARDIAN" | "OTHER";
export const RELATIONSHIP_OPTIONS: { value: Relationship; label: string }[] = [
  { value: "MOTHER", label: "Mother" },
  { value: "FATHER", label: "Father" },
  { value: "GUARDIAN", label: "Guardian" },
  { value: "OTHER", label: "Other" },
];
/// "Other" with its words is shown as the words ("Uncle"): the label alone would say nothing.
export const relationshipLabel = (r: Relationship | null, note?: string | null): string | null =>
  r === "OTHER" && note ? note : (RELATIONSHIP_OPTIONS.find((o) => o.value === r)?.label ?? null);

export type Blocked = { at: string; by: string | null; reason: string | null };

export type GuardianCard = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  codeAt: string | null;
  code: CodeStatus;
  children: number;
  otherBranches: number;
  blocked: number;
  /// No pupil is connected yet (task 0195); a code is made once one is.
  unconnected: boolean;
  /// The branch that registered a guardian with no pupil yet.
  registeredBranch: string | null;
  /// The small copy of their photograph (task 0144), when there is one.
  photoUrl?: string | null;
  /// The first few of their children in reach (task 0185); `children` is how many there are.
  kids: GuardianKid[];
};

export type GuardianKid = {
  studentId: string;
  name: string;
  className: string | null;
  relationship: Relationship | null;
  relationshipNote: string | null;
  blocked: boolean;
  archived: boolean;
  photoUrl?: string | null;
};

/// How many pupils one request may connect to a guardian (task 0185); the server holds the same number.
export const MAX_CHILDREN_AT_ONCE = 20;

/// One result of the pupil search (GET /api/v1/guardians/pupils).
export type PupilChoice = {
  id: string;
  name: string;
  admissionNo: string;
  className: string | null;
  branchName: string;
  guardians: string[];
  linked: boolean;
  photoUrl?: string | null;
};

/// A pupil chosen to be connected, with what was said about them.
export type ChosenPupil = PupilChoice & { relationship: "" | Relationship; relationshipNote?: string; isMain: boolean };

/// The `children` of the two connect requests.
export const childrenBody = (chosen: ChosenPupil[]) =>
  chosen.map((c) => ({
    studentId: c.id,
    ...(c.relationship ? { relationship: c.relationship } : {}),
    ...(c.relationship === "OTHER" && c.relationshipNote?.trim() ? { relationshipNote: c.relationshipNote.trim() } : {}),
    ...(c.isMain ? { isMain: true as const } : {}),
  }));

export type GuardianChild = {
  studentId: string;
  name: string;
  admissionNo: string;
  className: string | null;
  branchId: string;
  branchName: string;
  archived: boolean;
  relationship: Relationship | null;
  relationshipNote: string | null;
  isMain: boolean;
  blocked: Blocked | null;
  canManage: boolean;
};

export type GuardianDetail = {
  guardian: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    codeAt: string | null;
    code: CodeStatus;
    archived: boolean;
    /// No pupil is connected yet (task 0195), and the branch that registered them.
    unconnected: boolean;
    registeredBranch: string | null;
  };
  children: GuardianChild[];
  otherBranches: number;
  can: { edit: boolean; code: boolean };
};

/// One guardian of a pupil, as the pupil's Guardians dialog lists them.
export type PupilGuardian = {
  guardianId: string;
  name: string;
  phone: string | null;
  email: string | null;
  codeAt: string | null;
  code: CodeStatus;
  relationship: Relationship | null;
  relationshipNote: string | null;
  isMain: boolean;
  blocked: Blocked | null;
  otherChildren: number;
  canAct: boolean;
};

export type GuardianMatch = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  children: string[];
  otherBranches: number;
};

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const dayText = (iso: string): string => DAY.format(new Date(iso));

/// "Blocked on 19 Nov 2026 by Amina Bello: court order".
export const blockedText = (b: Blocked): string =>
  `Blocked on ${dayText(b.at)}${b.by ? ` by ${b.by}` : ""}${b.reason ? `: ${b.reason}` : ""}`;

/// A code in a few words, for a chip or a line (task 0186 D1): none, ended, or the term it is for.
export function codeText(code: CodeStatus): string {
  if (code.state === "NONE") return "No code yet";
  if (code.state === "ENDED") return "Code ended";
  return code.state === "PARTLY" ? `Code for ${code.term}, not all children` : `Code for ${code.term}`;
}
export const codeTone = (code: CodeStatus) => (code.state === "CURRENT" ? "ok" : "warn");
/// The same with the day it was made, for a guardian's details.
export function codeLine(code: CodeStatus, codeAt: string | null): string {
  if (!codeAt || code.state === "NONE") return "No code yet";
  const made = `Code made ${dayText(codeAt)}`;
  if (code.state === "ENDED") return `${made}. It has ended: make a new one.`;
  if (code.state === "PARTLY") return `${made}, for ${code.term}. It does not open every child: make a new one.`;
  return `${made}, for ${code.term}`;
}
