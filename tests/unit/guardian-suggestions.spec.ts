import { test, expect } from "@playwright/test";
import { STAFF_PERMISSIONS, resolvePermission } from "@/lib/academics/staff-permissions";
import { decisionBody, suggestionBody } from "@/lib/guardians/suggestion-input";
import { NOTE_MAX, REASON_MAX, SEARCH_MIN_LETTERS, SEARCH_SHOWN, phoneHint } from "@/lib/guardians/suggestion-rules";
import { noticeText } from "@/components/shell/NotificationsBell";

// Task 0194, the pure rules of class teachers' guardian suggestions: what a teacher sees of a phone number, what may be sent, what an administrator may answer, the switch's default.

const pupil = (studentId = "p1") => ({ studentId });
const NEW = { name: "Hajiya Zainab Bello", phone: "0803 111 2222" };

test.describe("what a teacher sees of an existing guardian's phone", () => {
  test("only the last 4 digits, however the number is written", () => {
    expect(phoneHint("08031112222")).toBe("••• 2222");
    expect(phoneHint("+234 803 111 2222")).toBe("••• 2222");
    expect(phoneHint("0803-111-2222")).toBe("••• 2222");
    expect(phoneHint("(0803) 111 2222")).toBe("••• 2222");
  });
  test("nothing for a missing or a too short number, and never any other digit", () => {
    expect(phoneHint(null)).toBeNull();
    expect(phoneHint(undefined)).toBeNull();
    expect(phoneHint("")).toBeNull();
    expect(phoneHint("123")).toBeNull();
    const shown = phoneHint("08031115678")!;
    for (const hidden of ["0803", "111", "08031115"]) expect(shown).not.toContain(hidden);
  });
  test("the search is for a name of at least 3 letters and answers at most 10", () => {
    expect([SEARCH_MIN_LETTERS, SEARCH_SHOWN]).toEqual([3, 10]);
  });
});

test.describe("what a class teacher may send", () => {
  test("a new guardian, with a phone, an e-mail or both, for one pupil", () => {
    expect(suggestionBody.safeParse({ ...NEW, pupils: [pupil()] }).success).toBe(true);
    expect(suggestionBody.safeParse({ name: "Zainab Bello", email: "z@example.com", pupils: [pupil()] }).success).toBe(true);
  });
  test("an existing guardian by id, for up to 20 pupils", () => {
    expect(suggestionBody.safeParse({ guardianId: "g1", pupils: [pupil()] }).success).toBe(true);
    const twenty = Array.from({ length: 20 }, (_, i) => pupil(`p${i}`));
    expect(suggestionBody.safeParse({ guardianId: "g1", pupils: twenty }).success).toBe(true);
    expect(suggestionBody.safeParse({ guardianId: "g1", pupils: [...twenty, pupil("p20")] }).success).toBe(false);
  });
  test("one guardian or the other, never both, never neither", () => {
    expect(suggestionBody.safeParse({ pupils: [pupil()] }).success).toBe(false);
    expect(suggestionBody.safeParse({ guardianId: "g1", name: "Zainab Bello", pupils: [pupil()] }).success).toBe(false);
    expect(suggestionBody.safeParse({ guardianId: "g1", phone: "0803", pupils: [pupil()] }).success).toBe(false);
  });
  test("a new guardian needs a name and a way to reach them", () => {
    expect(suggestionBody.safeParse({ name: "Zainab Bello", pupils: [pupil()] }).success).toBe(false);
    expect(suggestionBody.safeParse({ phone: "08031112222", pupils: [pupil()] }).success).toBe(false);
    expect(suggestionBody.safeParse({ name: "Z", phone: "08031112222", pupils: [pupil()] }).success).toBe(false);
    expect(suggestionBody.safeParse({ name: "Zainab Bello", email: "nope", pupils: [pupil()] }).success).toBe(false);
  });
  test("at least one pupil, none twice", () => {
    expect(suggestionBody.safeParse({ ...NEW, pupils: [] }).success).toBe(false);
    expect(suggestionBody.safeParse({ ...NEW, pupils: [pupil("a"), pupil("a")] }).success).toBe(false);
  });
  test("a relationship from the list; Other with its words (two letters at least)", () => {
    const one = (extra: object) => suggestionBody.safeParse({ ...NEW, pupils: [{ studentId: "p1", ...extra }] }).success;
    expect(one({ relationship: "MOTHER" })).toBe(true);
    expect(one({ relationship: null })).toBe(true);
    expect(one({ relationship: "OTHER", relationshipNote: "Aunt" })).toBe(true);
    expect(one({ relationship: "COUSIN" })).toBe(false);
    expect(one({ relationship: "OTHER", relationshipNote: "x" })).toBe(false);
  });
  test("never the main contact, a branch or anything not named: the schema is strict", () => {
    expect(suggestionBody.safeParse({ ...NEW, pupils: [{ studentId: "p1", isMain: true }] }).success).toBe(false);
    expect(suggestionBody.safeParse({ ...NEW, branchId: "b1", pupils: [pupil()] }).success).toBe(false);
    expect(suggestionBody.safeParse({ ...NEW, status: "APPROVED", pupils: [pupil()] }).success).toBe(false);
  });
  test("a note of at most 300 characters", () => {
    expect(NOTE_MAX).toBe(300);
    expect(suggestionBody.safeParse({ ...NEW, note: "x".repeat(300), pupils: [pupil()] }).success).toBe(true);
    expect(suggestionBody.safeParse({ ...NEW, note: "x".repeat(301), pupils: [pupil()] }).success).toBe(false);
  });
});

test.describe("what an administrator may answer", () => {
  test("approve, with or without a note; decline only with a reason", () => {
    expect(decisionBody.safeParse({ decision: "approve" }).success).toBe(true);
    expect(decisionBody.safeParse({ decision: "approve", reason: "Known family" }).success).toBe(true);
    expect(decisionBody.safeParse({ decision: "decline", reason: "Already has one" }).success).toBe(true);
    expect(decisionBody.safeParse({ decision: "decline" }).success).toBe(false);
    expect(decisionBody.safeParse({ decision: "decline", reason: "   " }).success).toBe(false);
    expect(decisionBody.safeParse({ decision: "decline", reason: null }).success).toBe(false);
  });
  test("nothing else is an answer, and a reason is kept short", () => {
    expect(decisionBody.safeParse({ decision: "maybe" }).success).toBe(false);
    expect(decisionBody.safeParse({ decision: "approve", extra: 1 }).success).toBe(false);
    expect(decisionBody.safeParse({ decision: "decline", reason: "x".repeat(REASON_MAX + 1) }).success).toBe(false);
  });
});

test.describe("the switch", () => {
  test("is off unless a branch turns it on, and only a stored true turns it on", () => {
    expect(STAFF_PERMISSIONS.classTeacherSuggestGuardians).toEqual({ key: "classTeacher.suggestGuardians", fallback: false });
    expect(resolvePermission("classTeacherSuggestGuardians", undefined)).toBe(false);
    expect(resolvePermission("classTeacherSuggestGuardians", { value: true })).toBe(true);
    for (const damaged of [false, "true", 1, null, {}])
      expect(resolvePermission("classTeacherSuggestGuardians", { value: damaged })).toBe(false);
  });
});

test.describe("the bell", () => {
  test("says how many pupils, naming none", () => {
    const base = { student: null, className: null, changed: [] };
    expect(noticeText({ ...base, kind: "GUARDIAN_SUGGESTED", pupils: 1 })).toBe("suggested a guardian for 1 pupil");
    expect(noticeText({ ...base, kind: "GUARDIAN_SUGGESTED", pupils: 3 })).toBe("suggested a guardian for 3 pupils");
    expect(noticeText({ ...base, kind: "GUARDIAN_SUGGESTED", pupils: null })).toBe("suggested a guardian for some pupils");
  });
});
