import "@/lib/zod-csp";
import { z } from "zod";
import { phoneKey } from "@/lib/programs/people-rules";
import { NOTE_MAX, NOTE_MIN } from "@/lib/guardians/relationship-note";
import type { Relationship } from "@/components/guardians/model";
import { blankToUndefined, letters, optionalEmail, optionalPhone, optionalText } from "./fields";
import type { BulkColumn, BulkEntity } from "./types";

// The guardian kind of the bulk entry (task 0190, requested 2026-12-15), client-safe: one row is ONE guardian and ONE child, found by admission number in the chosen branch. A guardian with
// several children is written on several rows; the same phone or e-mail and name is one guardian (what the single form does). What the database knows (the child exists, is not archived)
// and the save are in `guardians-server.ts`.
//
// Task 0195: the admission number may be left empty. Such a row makes the guardian only, "not connected to a pupil yet", registered to the branch chosen; the pupils are connected afterwards
// (the guardian's own page, or another file with admission numbers). A relationship or a main-contact "yes" belongs to a pupil, so on a row with no pupil it is a problem.

export type GuardianRow = {
  name: string;
  phone?: string;
  email?: string;
  /// Empty: the guardian is made with no pupil yet (task 0195).
  admissionNo?: string;
  /// Mother, Father, Guardian, Other, or a few words ("Uncle"); read by `relationshipOf`.
  relationship?: string;
  /// True makes this guardian the child's main contact; anything else leaves the usual rule (the first guardian of a child is the main contact).
  main?: boolean;
};

export const guardianColumns: BulkColumn[] = [
  {
    key: "name",
    label: "Guardian",
    aliases: ["guardianname", "parent", "parentname", "name", "fullname"],
    required: true,
    help: "The guardian's name, 2 to 100 characters. Write the same guardian again on the next row for each of their children",
  },
  {
    key: "phone",
    label: "Phone",
    aliases: ["phonenumber", "mobile", "mobilenumber", "tel", "telephone", "guardianphone"],
    required: false,
    help: "A phone number, or an e-mail address instead. The same phone and name is one guardian, however many rows",
  },
  {
    key: "email",
    label: "Email",
    aliases: ["emailaddress", "guardianemail"],
    required: false,
    help: "An e-mail address, or a phone number instead",
  },
  {
    key: "admissionNo",
    label: "Pupil admission number",
    aliases: [
      "admissionnumber",
      "admission",
      "admissionno",
      "pupil",
      "pupiladmissionno",
      "studentadmissionno",
      "child",
      "childadmissionno",
    ],
    required: false,
    help: "The admission number of one child of this guardian, in the branch you chose; one child per row. Leave it empty to add the guardian now and connect their children later",
  },
  {
    key: "relationship",
    label: "Relationship",
    aliases: ["relation", "relationshiptopupil", "relationshiptochild"],
    required: false,
    help: `Mother, Father, Guardian, Other, or a few words like Uncle or Grandmother (up to ${NOTE_MAX} characters); may be left empty`,
  },
  {
    key: "main",
    label: "Main contact",
    aliases: ["maincontact", "primary", "ismain", "primarycontact"],
    required: false,
    help: "Yes makes this guardian the child's main contact; otherwise the first guardian of a child is the main contact",
  },
];

const KNOWN: Record<string, Relationship> = {
  mother: "MOTHER",
  mum: "MOTHER",
  mom: "MOTHER",
  father: "FATHER",
  dad: "FATHER",
  guardian: "GUARDIAN",
  other: "OTHER",
};

/// What a Relationship cell means: Mother, Father, Guardian or Other (a few spellings), or any other short words, which are "Other" with those words kept. Null when it cannot be read
/// (a single letter, or too long).
export function relationshipOf(text: string): { relationship: Relationship; relationshipNote: string | null } | null {
  const words = text.trim().replace(/\s+/g, " ");
  const known = KNOWN[letters(words)];
  if (known) return { relationship: known, relationshipNote: null };
  if (words.length < NOTE_MIN || words.length > NOTE_MAX) return null;
  return { relationship: "OTHER", relationshipNote: words };
}

const toYesNo = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  const t = letters(v) || v.trim();
  if (t === "") return undefined;
  if (["yes", "y", "true", "main", "primary", "1"].includes(t)) return true;
  if (["no", "n", "false", "0"].includes(t)) return false;
  return v;
};

export const guardianRowSchema = z
  .object({
    name: z.string().trim().min(2, "Write the guardian's name.").max(100, "Use at most 100 characters."),
    phone: optionalPhone,
    email: optionalEmail,
    admissionNo: optionalText(40),
    relationship: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .refine(
          (t) => relationshipOf(t) !== null,
          `Write Mother, Father, Guardian, Other, or a few words (${NOTE_MIN} to ${NOTE_MAX} characters).`,
        )
        .optional(),
    ),
    main: z.preprocess(toYesNo, z.boolean({ error: "Write yes or no." }).optional()),
  })
  .refine((row) => Boolean(row.phone || row.email), {
    message: "Give the guardian's phone number or e-mail address.",
    path: ["phone"],
  })
  .superRefine((row, ctx) => {
    if (row.admissionNo) return;
    // No pupil on this row (task 0195): what belongs to a pupil has nowhere to go.
    if (row.relationship)
      ctx.addIssue({
        code: "custom",
        path: ["relationship"],
        message: "A relationship is to a pupil: write the admission number, or leave the relationship empty.",
      });
    if (row.main === true)
      ctx.addIssue({
        code: "custom",
        path: ["main"],
        message: "Main contact is for a pupil: write the admission number, or leave this empty.",
      });
  }) as unknown as z.ZodType<GuardianRow>;

/// Who a row's guardian is, for comparing rows: the phone (as digits) or else the e-mail, and the name without capitals or repeated spaces. Mirrors how the single form finds one.
export const guardianKeyOf = (row: Pick<GuardianRow, "name" | "phone" | "email">): string =>
  `${(row.phone ? phoneKey(row.phone) : null) ?? row.email?.trim().toLowerCase() ?? ""}|${row.name.trim().replace(/\s+/g, " ").toLowerCase()}`;

export const guardianEntity: BulkEntity<GuardianRow> = {
  id: "guardians",
  label: "guardians",
  columns: guardianColumns,
  rowSchema: guardianRowSchema,
  uniqueKeys: [],
  repeats: {
    of: (row) => `${guardianKeyOf(row)}|${(row.admissionNo ?? "").toLowerCase()}`,
    message: (first) => `This guardian with this pupil (or with no pupil) is already on row ${first}.`,
  },
};
