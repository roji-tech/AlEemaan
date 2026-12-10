import { expect, test } from "@playwright/test";
import { filterQueue, groupQueue, orderBySubmission, type ReviewRow } from "../../src/components/results/review-view";
import { profileHref } from "../../src/components/users/model-history";

const row = (arm: string, subject: string, counts: Record<string, number>): ReviewRow => ({
  classArmId: `arm-${arm}`,
  armName: arm,
  subjectId: `sub-${subject}`,
  subjectName: subject,
  counts,
});
const queue = [
  row("JSS 10 A", "Maths", { DRAFT: 3 }),
  row("JSS 2 A", "Maths", { SUBMITTED: 5 }),
  row("JSS 2 A", "English", { SUBMITTED: 2, APPROVED: 1 }),
];

test.describe("Review queue view (task 0168)", () => {
  test("search matches class or subject, any order, ignoring case", () => {
    expect(filterQueue(queue, "maths", "")).toHaveLength(2);
    expect(filterQueue(queue, "jss 2", "")).toHaveLength(2);
    expect(filterQueue(queue, "ENGLISH jss", "")).toHaveLength(1);
    expect(filterQueue(queue, "  ", "")).toHaveLength(3);
    expect(filterQueue(queue, "physics", "")).toHaveLength(0);
  });

  test("a status keeps only rows that have results in it", () => {
    expect(filterQueue(queue, "", "SUBMITTED")).toHaveLength(2);
    expect(filterQueue(queue, "", "APPROVED")).toHaveLength(1);
    expect(filterQueue(queue, "maths", "SUBMITTED")).toHaveLength(1);
    expect(filterQueue(queue, "", "LOCKED")).toHaveLength(0);
  });

  test("by class: classes in natural order, subjects inside, counts summed", () => {
    const g = groupQueue(queue, "class");
    expect(g.map((x) => x.title)).toEqual(["JSS 2 A", "JSS 10 A"]);
    expect(g[0].rows.map((r) => r.subjectName)).toEqual(["English", "Maths"]);
    expect(g[0].counts).toEqual({ SUBMITTED: 7, APPROVED: 1 });
  });

  test("by subject: each subject lists its classes", () => {
    const g = groupQueue(queue, "subject");
    expect(g.map((x) => x.title)).toEqual(["English", "Maths"]);
    expect(g[1].rows.map((r) => r.armName)).toEqual(["JSS 2 A", "JSS 10 A"]);
    expect(g[1].counts).toEqual({ DRAFT: 3, SUBMITTED: 5 });
  });

  test("submission order: the longest-waiting group first, drafts-only last, ties in natural order", () => {
    const at = (iso: string) => [{ at: iso }];
    const rows: ReviewRow[] = [
      { ...row("JSS 2 A", "Maths", { SUBMITTED: 5 }), submitted: at("2026-12-03T10:00:00Z") },
      { ...row("JSS 10 A", "Maths", { DRAFT: 3 }) },
      { ...row("JSS 2 A", "English", { SUBMITTED: 2 }), submitted: [{ at: "2026-12-05T10:00:00Z" }, { at: "2026-12-02T10:00:00Z" }] },
      { ...row("JSS 1 A", "Art", { DRAFT: 1 }) },
      { ...row("JSS 1 A", "Biology", { SUBMITTED: 1 }), submitted: at("2026-12-03T10:00:00Z") },
    ];
    expect(orderBySubmission(rows).map((r) => `${r.armName} ${r.subjectName}`)).toEqual([
      "JSS 2 A English", // earliest time in it is 2 Dec
      "JSS 1 A Biology", // 3 Dec, ties with the next by class, then subject
      "JSS 2 A Maths",
      "JSS 1 A Art", // nothing submitted yet: last, in natural order
      "JSS 10 A Maths",
    ]);
    expect(rows[0].armName).toBe("JSS 2 A"); // the input is not reordered in place
    expect(orderBySubmission([])).toEqual([]);
  });
});

test.describe("Invitation history profile link (task 0167)", () => {
  test("only an accepted invitation has a profile: the staff file, else the Users search", () => {
    const base = { email: "a+b@school.test", staffRecordId: null, acceptedAt: null };
    expect(profileHref(base)).toBeNull();
    expect(profileHref({ ...base, acceptedAt: "2026-12-01T10:00:00Z" })).toBe("/users?q=a%2Bb%40school.test");
    expect(profileHref({ ...base, acceptedAt: "2026-12-01T10:00:00Z", staffRecordId: "cl123" })).toBe("/staff/cl123");
  });
});

import { readSnapshot, snapshotLines, snapshotOf } from "../../src/lib/academics/draft-snapshot";

test.describe("Draft snapshots (task 0169)", () => {
  const content = (ca1: number, exam: number, total: number) => ({
    componentScores: [
      { name: "CA 1", max: 10, score: ca1 },
      { name: "CA 2", max: 10, score: 7 },
    ],
    examScore: String(exam),
    examMax: "60",
    total: String(total),
    maxScore: "100",
    gradeLetter: "B",
  });

  test("a first save lists every mark and the total", () => {
    expect(snapshotLines(snapshotOf(content(8, 40, 55)), null)).toEqual([
      "CA 1 8 of 10",
      "CA 2 7 of 10",
      "Exam 40 of 60",
      "Total 55 of 100, grade B",
    ]);
  });

  test("a change lists only what changed, with before → after", () => {
    const before = snapshotOf(content(8, 40, 55));
    const after = snapshotOf(content(9, 40, 56));
    expect(snapshotLines(after, before)).toEqual(["CA 1 8 → 9 of 10", "Total 55 → 56 of 100, grade B"]);
  });

  test("the snapshot survives the audit log's JSON and a bad value reads as none", () => {
    const snap = snapshotOf(content(8, 40, 55));
    expect(readSnapshot(JSON.parse(JSON.stringify(snap)))).toEqual(snap);
    expect(readSnapshot(null)).toBeNull();
    expect(readSnapshot({ parts: "x" })).toBeNull();
    expect(snapshotOf({ ...content(1, 1, 1), componentScores: "broken" }).parts).toEqual([]);
  });
});
