import "../support/env";
import { test, expect } from "@playwright/test";
import { guardianColumns, guardianEntity, relationshipOf } from "@/lib/bulk/guardians";
import { validateRows } from "@/lib/bulk/validate";

// Task 0190: the guardian kind of the bulk entry. One row is one guardian and one child. Pure rules, shared by the browser and the server.

const row = (line: number, values: Record<string, string>) => ({ line, values });
const GOOD = { name: "Mrs Bello", phone: "08031112222", email: "", admissionNo: "2026/0001", relationship: "", main: "" };
const check = (values: Record<string, string>) => validateRows(guardianEntity, [row(2, { ...GOOD, ...values })]);

test("a whole row is ready, with a phone or with an e-mail", () => {
  expect(check({}).verdicts[0].status).toBe("ready");
  expect(check({ phone: "", email: "mrs@example.com" }).verdicts[0].status).toBe("ready");
});

test("every column has a rule that can refuse it", () => {
  const bad: Record<string, Record<string, string>> = {
    name: { name: "M" },
    phone: { phone: "", email: "" }, // neither phone nor e-mail
    email: { email: "not-an-email" },
    admissionNo: { admissionNo: "x".repeat(41) }, // optional since task 0195: only too long is refused
    relationship: { relationship: "x" },
    main: { main: "maybe" },
  };
  for (const c of guardianColumns) {
    const verdict = check(bad[c.key]).verdicts[0];
    expect(verdict.status, c.key).toBe("error");
    expect(
      verdict.problems.map((p) => p.column),
      c.key,
    ).toContain(c.key);
  }
});

test("a phone Excel kept as a number, and a main contact written in words", () => {
  const { ok } = check({ phone: "8031112222", main: "Yes" });
  expect(ok[0].row).toMatchObject({ phone: "08031112222", main: true });
  expect(check({ main: "no" }).ok[0].row.main).toBe(false);
  expect(check({ main: "" }).ok[0].row.main).toBeUndefined();
});

test("Mother, Father, Guardian and Other in a few spellings; anything else is Other in those words", () => {
  expect(relationshipOf("Mum")).toEqual({ relationship: "MOTHER", relationshipNote: null });
  expect(relationshipOf(" FATHER ")).toEqual({ relationship: "FATHER", relationshipNote: null });
  expect(relationshipOf("guardian")).toEqual({ relationship: "GUARDIAN", relationshipNote: null });
  expect(relationshipOf("other")).toEqual({ relationship: "OTHER", relationshipNote: null });
  expect(relationshipOf("Family   friend")).toEqual({ relationship: "OTHER", relationshipNote: "Family friend" });
  expect(relationshipOf("U")).toBeNull();
  expect(relationshipOf("x".repeat(61))).toBeNull();
});

test("the same guardian and pupil twice is refused on the second row; the same guardian with two pupils is not", () => {
  const rows = [
    row(2, GOOD),
    row(3, { ...GOOD, name: "mrs  bello", phone: "+234 803 111 2222" }), // the same person, written another way
    row(4, { ...GOOD, admissionNo: "2026/0002" }),
  ];
  const { verdicts } = validateRows(guardianEntity, rows);
  expect(verdicts.map((v) => v.status)).toEqual(["ready", "error", "ready"]);
  expect(verdicts[1].problems[0].message).toContain("row 2");
});

test("headers are read under their usual names", () => {
  const found = (alias: string) => guardianColumns.find((c) => c.aliases.includes(alias))?.key;
  expect([found("parentname"), found("mobile"), found("admissionnumber"), found("maincontact")]).toEqual([
    "name",
    "phone",
    "admissionNo",
    "main",
  ]);
});

// Task 0195: a guardian may be added before any pupil is connected.
test("an empty admission number is a guardian with no pupil yet: ready, and the phone or e-mail rule still holds", () => {
  const { verdicts, ok } = check({ admissionNo: "" });
  expect(verdicts[0].status).toBe("ready");
  expect(ok[0].row.admissionNo).toBeUndefined();
  expect(check({ admissionNo: "", phone: "", email: "" }).verdicts[0].status).toBe("error"); // the contact rule still holds
});

test("a relationship or a main contact 'yes' on a row with no pupil is refused on its own column; 'no' and empty are not", () => {
  const rel = check({ admissionNo: "", relationship: "Mother" }).verdicts[0];
  expect(rel.status).toBe("error");
  expect(rel.problems.map((p) => p.column)).toEqual(["relationship"]);
  const main = check({ admissionNo: "", main: "yes" }).verdicts[0];
  expect(main.problems.map((p) => p.column)).toEqual(["main"]);
  expect(check({ admissionNo: "", main: "no" }).verdicts[0].status).toBe("ready");
  expect(check({ admissionNo: "", main: "" }).verdicts[0].status).toBe("ready");
  expect(check({ relationship: "Mother", main: "yes" }).verdicts[0].status).toBe("ready"); // with a pupil they are as before
});

test("the same guardian twice with no pupil is a repeat; once with a pupil and once without is not", () => {
  const none = { ...GOOD, admissionNo: "" };
  const twice = validateRows(guardianEntity, [row(2, none), row(3, { ...none, name: "MRS BELLO" })]);
  expect(twice.verdicts.map((v) => v.status)).toEqual(["ready", "error"]);
  expect(twice.verdicts[1].problems[0].message).toContain("row 2");
  const both = validateRows(guardianEntity, [row(2, GOOD), row(3, none)]);
  expect(both.verdicts.map((v) => v.status)).toEqual(["ready", "ready"]);
});

test("the admission number column is optional, so a file of only guardians can be read", () => {
  expect(guardianColumns.find((c) => c.key === "admissionNo")?.required).toBe(false);
  expect(guardianColumns.filter((c) => c.required).map((c) => c.key)).toEqual(["name"]);
});
