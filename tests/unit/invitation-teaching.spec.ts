import { expect, test } from "@playwright/test";
import {
  MAX_PRESET_ARMS,
  MAX_PRESET_ASSIGNMENTS,
  describeTeaching,
  readTeachingPreset,
  summariseTeaching,
  teachingPreset,
} from "@/lib/invitations/teaching-rules";
import { invitationBody } from "@/lib/invitations/rules";
import { NAME_PART_MAX_LENGTH, checkNamePart } from "@/lib/auth/profile-policy";

// The classes and subjects an invitation presets, and the two name boxes of the accept page (task 0172): the rules with no database in them.

const arm = (n: number, subjects = 1, classTeacher = false) => ({
  classArmId: `arm${n}`,
  classTeacher,
  subjectIds: Array.from({ length: subjects }, (_, i) => `sub${i}`),
});

test.describe("the preset's shape", () => {
  test("a class with the class teacher switch, with subjects, or with both is fine", () => {
    expect(teachingPreset.safeParse({ arms: [arm(1, 0, true), arm(2, 3), arm(3, 2, true)] }).success).toBe(true);
  });

  test("an empty list, a class with nothing to do, a class twice and a subject twice are refused", () => {
    expect(teachingPreset.safeParse({ arms: [] }).success).toBe(false);
    expect(teachingPreset.safeParse({ arms: [arm(1, 0, false)] }).success).toBe(false);
    expect(teachingPreset.safeParse({ arms: [arm(1), arm(1)] }).success).toBe(false);
    expect(teachingPreset.safeParse({ arms: [{ classArmId: "a", classTeacher: false, subjectIds: ["x", "x"] }] }).success).toBe(false);
  });

  test("the limits hold: classes, and subjects in all (accepting writes them in one transaction)", () => {
    const manyArms = Array.from({ length: MAX_PRESET_ARMS + 1 }, (_, i) => arm(i, 1));
    expect(teachingPreset.safeParse({ arms: manyArms }).success).toBe(false);
    expect(teachingPreset.safeParse({ arms: manyArms.slice(0, MAX_PRESET_ARMS) }).success).toBe(true);
    // 4 classes of 40 subjects = 160 > MAX_PRESET_ASSIGNMENTS
    const tooManyPairs = Array.from({ length: 4 }, (_, i) => arm(i, 40));
    expect(MAX_PRESET_ASSIGNMENTS).toBeLessThan(160);
    expect(teachingPreset.safeParse({ arms: tooManyPairs }).success).toBe(false);
    expect(teachingPreset.safeParse({ arms: [arm(1, 41)] }).success).toBe(false);
  });

  test("a key that is not named is refused, wherever it is (nothing is smuggled in)", () => {
    expect(teachingPreset.safeParse({ arms: [arm(1)], extra: true }).success).toBe(false);
    expect(teachingPreset.safeParse({ arms: [{ ...arm(1), branchId: "other" }] }).success).toBe(false);
  });

  test("a stored value that does not have the shape is ignored, never applied", () => {
    expect(readTeachingPreset(null)).toBeNull();
    expect(readTeachingPreset(undefined)).toBeNull();
    for (const damaged of ["text", 7, [], {}, { arms: "x" }, { arms: [{ classArmId: "a" }] }, { arms: [arm(1)], extra: 1 }])
      expect(readTeachingPreset(damaged)).toBeNull();
    expect(readTeachingPreset({ arms: [arm(1, 2, true)] })).toEqual({ arms: [arm(1, 2, true)] });
  });

  test("the summary the pending list shows", () => {
    expect(summariseTeaching(null)).toBeNull();
    const summary = summariseTeaching({ arms: [arm(1, 2, true), arm(2, 3), arm(3, 0, true)] });
    expect(summary).toEqual({ classTeacherOf: 2, subjects: 5 });
    expect(describeTeaching(summary!)).toBe("Class teacher of 2 classes, 5 subjects");
    expect(describeTeaching({ classTeacherOf: 1, subjects: 0 })).toBe("Class teacher of 1 class");
    expect(describeTeaching({ classTeacherOf: 0, subjects: 1 })).toBe("1 subject");
  });
});

test.describe("the invitation body with a preset", () => {
  const base = { email: "a@b.test", role: "TEACHING_STAFF" } as const;

  test("one branch may carry a preset; several branches may not", () => {
    expect(invitationBody.safeParse({ ...base, branchId: "b1", teaching: { arms: [arm(1)] } }).success).toBe(true);
    const several = invitationBody.safeParse({ ...base, branchIds: ["b1", "b2"], teaching: { arms: [arm(1)] } });
    expect(several.success).toBe(false);
    expect(JSON.stringify(several.error?.issues)).toContain("one branch only");
  });

  test("a damaged preset refuses the whole request", () => {
    expect(invitationBody.safeParse({ ...base, branchId: "b1", teaching: { arms: [] } }).success).toBe(false);
    expect(invitationBody.safeParse({ ...base, branchId: "b1", teaching: "all" }).success).toBe(false);
  });
});

test.describe("one part of a name (the first or the last name on the accept page)", () => {
  test("is normalised: trimmed, inner spaces collapsed, NFC", () => {
    expect(checkNamePart("  Mary   Ann ", "first name")).toEqual({ ok: true, name: "Mary Ann" });
    expect(checkNamePart("Amélie", "first name")).toEqual({ ok: true, name: "Amélie" });
  });

  test("blank or invisible-only is refused, with a sentence that names the box", () => {
    expect(checkNamePart("   ", "first name")).toEqual({ ok: false, message: "Enter your first name." });
    expect(checkNamePart("\u200B\u200B", "last name")).toEqual({ ok: false, message: "Enter your last name." });
  });

  test("control characters and direction overrides are refused; names of every script are not", () => {
    expect(checkNamePart("Evil\u202Ename", "last name").ok).toBe(false);
    expect(checkNamePart("A\u0000B", "last name").ok).toBe(false);
    for (const fine of ["Oluwaseyifunmitan", "Abu-Bakr", "O'Neil", "Nwachukwu Ifeanyi", "محمد", "Àdélé"])
      expect(checkNamePart(fine, "first name").ok).toBe(true);
  });

  test("the longest part is NAME_PART_MAX_LENGTH, and first + space + last always fits the account's name", () => {
    expect(checkNamePart("a".repeat(NAME_PART_MAX_LENGTH), "first name").ok).toBe(true);
    expect(checkNamePart("a".repeat(NAME_PART_MAX_LENGTH + 1), "first name")).toEqual({
      ok: false,
      message: `Use at most ${NAME_PART_MAX_LENGTH} characters.`,
    });
    expect(NAME_PART_MAX_LENGTH * 2 + 1).toBeLessThanOrEqual(100); // NAME_MAX_LENGTH
  });
});
