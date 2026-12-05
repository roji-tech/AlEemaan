import { test, expect } from "@playwright/test";
import { sampleCard, sampleSubjects } from "../../src/lib/results/template-preview-rules";

// Task 0160: the sample card carries no score and nothing that would make it look issued.
const card = () =>
  sampleCard({
    school: { name: "School", principal: null, motto: null, address: null, phone: null },
    branch: { id: "b", name: "Branch" },
    classOf: null,
    period: { id: "p", label: "1st Term", session: "2026/2027" },
    subjects: [
      { id: "m", name: "Mathematics" },
      { id: "e", name: "English" },
    ],
    totalMax: 100,
    traits: [{ id: "g", title: "Conduct", showSign: false, traits: [{ id: "t", name: "Neatness" }] }],
    legend: [{ min: 0, max: 100, letter: "A", remark: "Excellent" }],
    layout: { code: "BASIC", name: "Basic", options: { logo: true, verifyLinks: true } },
  });

test("every score, position, grade, remark and rating is empty; what a mark is out of stays", () => {
  const c = card();
  expect(c.blank).toBe(true);
  expect(c.student).toMatchObject({ name: "Sample Pupil", admissionNo: "SAMPLE", gender: "" });
  for (const s of c.subjects)
    expect(s).toMatchObject({ caTotal: 0, exam: 0, total: 0, max: 100, gradeLetter: "", gradeRemark: "", verificationToken: null });
  expect(c.summary).toEqual({ subjectCount: 2, totalScore: 0, totalMax: 200, average: null, position: null, classSize: null });
  expect(c.traits![0].traits[0].rating).toBeNull();
  expect(c.remarks).toEqual({ teacher: null, principal: null });
});

test("no signature images and no verification links, whatever the look says", () => {
  const c = card();
  expect(c.signatures).toBeNull();
  expect(c.layout!.options).toEqual({ logo: true, verifyLinks: false });
});

test("sample subjects: the Arabic sheets use their paper's own", () => {
  expect(sampleSubjects("BASIC").map((s) => s.name)).toContain("Mathematics");
  expect(sampleSubjects("ARABIC_PRIMARY")[0].name).toBe("Qur'an Reading");
});
