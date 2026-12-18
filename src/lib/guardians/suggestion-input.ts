import { z } from "zod";
import { GuardianRelationship } from "@prisma/client";
import { MAX_CHILDREN_AT_ONCE } from "@/components/guardians/model";
import { relationshipNoteField } from "./relationship-note";
import { NOTE_MAX, REASON_MAX } from "./suggestion-rules";

// What a class teacher sends, and what an administrator answers (task 0194). Pure rules, no database: who may suggest for which pupil is asked in ./suggestions.

const pupil = z.strictObject({
  studentId: z.string().trim().min(1).max(64),
  relationship: z.enum(GuardianRelationship).nullable().optional(),
  relationshipNote: relationshipNoteField,
});

const email = z
  .union([z.literal(""), z.email("Write a whole e-mail address.").max(254)])
  .nullable()
  .optional();

/// One guardian, existing (`guardianId`) or new (`name`, and a phone and/or an e-mail), for one to MAX_CHILDREN_AT_ONCE pupils. No main contact: that stays with administrators.
export const suggestionBody = z
  .strictObject({
    guardianId: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(2, "Write the guardian's name.").max(100).optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    email,
    note: z.string().trim().max(NOTE_MAX, `At most ${NOTE_MAX} characters.`).nullable().optional(),
    pupils: z
      .array(pupil)
      .min(1, "Choose at least one pupil.")
      .max(MAX_CHILDREN_AT_ONCE, `Choose at most ${MAX_CHILDREN_AT_ONCE} pupils at a time.`)
      .refine((list) => new Set(list.map((p) => p.studentId)).size === list.length, "A pupil is listed twice."),
  })
  .superRefine((b, ctx) => {
    if (b.guardianId) {
      if (b.name || b.phone || b.email)
        ctx.addIssue({ code: "custom", path: ["guardianId"], message: "Choose a guardian or write a new one, not both." });
      return;
    }
    if (!b.name) ctx.addIssue({ code: "custom", path: ["name"], message: "Write the guardian's name." });
    if (!b.phone?.trim() && !b.email?.trim())
      ctx.addIssue({ code: "custom", path: ["phone"], message: "Give the guardian's phone number or e-mail address." });
  });
export type SuggestionBody = z.infer<typeof suggestionBody>;

export const decisionBody = z
  .strictObject({
    decision: z.enum(["approve", "decline"]),
    reason: z.string().trim().max(REASON_MAX, `At most ${REASON_MAX} characters.`).nullable().optional(),
  })
  .refine((b) => b.decision === "approve" || Boolean(b.reason?.trim()), { message: "Say why you are declining.", path: ["reason"] });
export type DecisionBody = z.infer<typeof decisionBody>;
