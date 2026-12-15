import { z } from "zod";
import { GuardianRelationship } from "@prisma/client";
import { MAX_CHILDREN_AT_ONCE } from "@/components/guardians/model";
import { relationshipNoteField } from "./relationship-note";

// What Users > Guardians sends to connect pupils to a guardian (task 0185). Pure rules, no database: who may link which pupil is asked in ./linking.

const child = z.strictObject({
  studentId: z.string().trim().min(1).max(64),
  relationship: z.enum(GuardianRelationship).nullable().optional(),
  relationshipNote: relationshipNoteField,
  // Only ever "make them the main contact": leaving it out keeps the rule (the first guardian of a pupil is the main contact).
  isMain: z.literal(true).optional(),
});

export const childrenInput = z
  .array(child)
  .min(1, "Choose at least one pupil.")
  .max(MAX_CHILDREN_AT_ONCE, `Choose at most ${MAX_CHILDREN_AT_ONCE} pupils at a time.`)
  .refine((list) => new Set(list.map((c) => c.studentId)).size === list.length, "A pupil is listed twice.");

export const addChildrenBody = z.strictObject({ children: childrenInput });

export const newGuardianBody = z
  .strictObject({
    name: z.string().trim().min(2, "Write the guardian's name.").max(100),
    phone: z.string().trim().max(40).nullable().optional(),
    email: z
      .union([z.literal(""), z.email("Write a whole e-mail address.").max(254)])
      .nullable()
      .optional(),
    children: childrenInput,
  })
  .refine((b) => Boolean(b.phone?.trim() || b.email?.trim()), {
    message: "Give the guardian's phone number or e-mail address.",
    path: ["phone"],
  });

export type ChildLink = z.infer<typeof child>;
