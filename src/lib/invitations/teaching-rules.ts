import "@/lib/zod-csp";
import { z } from "zod";

// The classes and subjects an invitation presets for a teacher (task 0172), with NO database in it: the invite form, the route and the accepting code read the same shape.
//
//   { arms: [{ classArmId, classTeacher, subjectIds }] }
//
// One entry per class arm: is the person a class teacher of it, and which subjects do they teach there. The database checks that the arms and subjects are live, of the branch, and that the
// class studies the subject (`lib/invitations/teaching.ts`); this file holds only the shape and its limits.

/// The most class arms one invitation presets, and the most subjects in one of them: a teacher with more than this is set up on the staff record.
export const MAX_PRESET_ARMS = 30;
export const MAX_PRESET_SUBJECTS_PER_ARM = 40;
/// The most (arm, subject) pairs in all: accepting writes them in one transaction, which must stay short.
export const MAX_PRESET_ASSIGNMENTS = 120;

const id = z.string().min(1).max(64);

export const teachingPreset = z
  .strictObject({
    arms: z
      .array(
        z.strictObject({
          classArmId: id,
          classTeacher: z.boolean(),
          subjectIds: z.array(id).max(MAX_PRESET_SUBJECTS_PER_ARM, `Choose at most ${MAX_PRESET_SUBJECTS_PER_ARM} subjects for one class.`),
        }),
      )
      .min(1, "Add at least one class, or leave the classes out.")
      .max(MAX_PRESET_ARMS, `Preset at most ${MAX_PRESET_ARMS} classes here; add the rest on the staff record.`),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    let pairs = 0;
    value.arms.forEach((arm, index) => {
      if (seen.has(arm.classArmId))
        ctx.addIssue({ code: "custom", path: ["arms", index, "classArmId"], message: "Each class is listed once." });
      seen.add(arm.classArmId);
      if (new Set(arm.subjectIds).size !== arm.subjectIds.length)
        ctx.addIssue({ code: "custom", path: ["arms", index, "subjectIds"], message: "Each subject is chosen once." });
      if (!arm.classTeacher && arm.subjectIds.length === 0)
        ctx.addIssue({ code: "custom", path: ["arms", index], message: "A class needs the class teacher switch or at least one subject." });
      pairs += arm.subjectIds.length;
    });
    if (pairs > MAX_PRESET_ASSIGNMENTS)
      ctx.addIssue({
        code: "custom",
        path: ["arms"],
        message: `Preset at most ${MAX_PRESET_ASSIGNMENTS} subjects in all; add the rest on the staff record.`,
      });
  });

export type TeachingPreset = z.infer<typeof teachingPreset>;

/// What a stored column holds, or null when it is empty or does not have the shape (a damaged value is ignored, never applied).
export function readTeachingPreset(value: unknown): TeachingPreset | null {
  if (value === null || value === undefined) return null;
  const parsed = teachingPreset.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/// What a list says about a preset: how many classes the person will be class teacher of, and how many (class, subject) pairs they will teach. Null when there is no preset.
export type TeachingSummary = { classTeacherOf: number; subjects: number };

export function summariseTeaching(preset: TeachingPreset | null): TeachingSummary | null {
  if (!preset) return null;
  return {
    classTeacherOf: preset.arms.filter((a) => a.classTeacher).length,
    subjects: preset.arms.reduce((sum, a) => sum + a.subjectIds.length, 0),
  };
}

/// "Class teacher of 2 classes, 5 subjects" for the Pending invitations list.
export function describeTeaching(summary: TeachingSummary): string {
  const parts: string[] = [];
  if (summary.classTeacherOf > 0)
    parts.push(`class teacher of ${summary.classTeacherOf} ${summary.classTeacherOf === 1 ? "class" : "classes"}`);
  if (summary.subjects > 0) parts.push(`${summary.subjects} ${summary.subjects === 1 ? "subject" : "subjects"}`);
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
