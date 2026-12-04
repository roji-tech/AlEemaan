import { test, expect } from "@playwright/test";
import { generateReportCardHtml } from "../../src/lib/academics/report-card-export";
import type { Card } from "../../src/components/results/ReportCard";

test.describe("generateReportCardHtml", () => {
  const mockCard: Card = {
    school: {
      name: "Al-Eemaan Model Academy",
      principal: "Dr. A. Rahman",
      motto: "Knowledge & Piety",
      address: "12 Education Way, Kaduna",
      phone: "+234 800 000 0000",
    },
    branch: { id: "br-1", name: "Main Campus" },
    student: {
      id: "std-1",
      name: "Zainab Abdullahi",
      admissionNo: "ADM/2026/042",
      gender: "FEMALE",
    },
    class: { group: "JSS 2", arm: "A" },
    period: { id: "prd-1", label: "First Term", session: "2026/2027" },
    subjects: [
      {
        subjectId: "sub-1",
        name: "Mathematics",
        caTotal: 28,
        exam: 54,
        total: 82,
        max: 100,
        percent: 82,
        gradeLetter: "A",
        gradeRemark: "Distinction",
        status: "PUBLISHED",
        verificationToken: "token_abc_123_456_7890",
      },
      {
        subjectId: "sub-2",
        name: "English Studies",
        caTotal: 25,
        exam: 45,
        total: 70,
        max: 100,
        percent: 70,
        gradeLetter: "B",
        gradeRemark: "Credit",
        status: "PUBLISHED",
        verificationToken: "token_def_456_789_0123",
      },
    ],
    summary: {
      subjectCount: 2,
      totalScore: 152,
      totalMax: 200,
      average: 76,
      position: 1,
      classSize: 30,
    },
    remarks: {
      teacher: "Excellent performance, keep it up.",
      principal: "Commendable achievement.",
    },
    legend: [
      { min: 75, max: 100, letter: "A", remark: "Distinction" },
      { min: 65, max: 74, letter: "B", remark: "Credit" },
    ],
    allPublished: true,
    preview: false,
  };

  test("an optional subject not offered is named with no figures, escaped, and nothing is added without one (task 0148)", () => {
    const plain = generateReportCardHtml(mockCard, "https://x.test");
    expect(plain).not.toContain("Not offered");
    const html = generateReportCardHtml(
      { ...mockCard, notOffered: [{ subjectId: "sub-9", name: "French <b>", arabicText: null }] },
      "https://x.test",
    );
    expect(html).toContain("French &lt;b&gt;");
    expect(html).toContain('<td colspan="5"');
    expect(html).toContain("Not offered");
    expect(html).not.toContain("French <b>");
    // with no marked subject at all the line stands instead of the "no results" sentence
    const only = generateReportCardHtml(
      { ...mockCard, subjects: [], notOffered: [{ subjectId: "sub-9", name: "French", arabicText: null }] },
      "https://x.test",
    );
    expect(only).not.toContain("No published results for this term.");
  });

  test("produces standalone HTML document with A4 page rules and escaped entities", () => {
    const html = generateReportCardHtml(mockCard, "https://school.aleemaan.edu.ng");
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("@page {");
    expect(html).toContain("size: A4 portrait");
    expect(html).toContain("Al-Eemaan Model Academy");
    expect(html).toContain("Zainab Abdullahi");
    expect(html).toContain("ADM/2026/042");
    expect(html).toContain("Mathematics");
    expect(html).toContain("English Studies");
    expect(html).toContain("1st");
    expect(html).toContain("of 30");
    expect(html).toContain("window.print()");
  });

  // Task 0121 / 0126: the downloaded card follows the same two options as the screen: the arm and the verify block are shown only on exactly true.
  test("the arm and the verification links are left out unless the layout says true", () => {
    const url = "https://school.aleemaan.edu.ng/verify/token_abc_123_456_7890";
    const off = generateReportCardHtml(mockCard, "https://school.aleemaan.edu.ng");
    expect(off).not.toContain(url);
    expect(off).not.toContain("Public Verification Records");
    expect(off).toContain("<dd>JSS 2</dd>");
    for (const options of [{ verifyLinks: false, classArm: false }, { verifyLinks: "yes" as unknown as boolean }]) {
      const html = generateReportCardHtml(
        { ...mockCard, layout: { code: "STANDARD", options } as Card["layout"] },
        "https://school.aleemaan.edu.ng",
      );
      expect(html).not.toContain(url);
    }
    const on = generateReportCardHtml(
      { ...mockCard, layout: { code: "STANDARD", options: { verifyLinks: true, classArm: true } } as Card["layout"] },
      "https://school.aleemaan.edu.ng",
    );
    expect(on).toContain(url);
    expect(on).toContain("Public Verification Records");
    expect(on).toContain("<dd>JSS 2 A</dd>");
  });

  test("escapes malicious scripts in student name or subject name", () => {
    const maliciousCard: Card = {
      ...mockCard,
      student: {
        ...mockCard.student,
        name: "<script>alert('xss')</script> Fatima",
      },
      subjects: [
        {
          ...mockCard.subjects[0],
          name: "<img src=x onerror=alert(1)> Physics",
        },
      ],
    };
    const html = generateReportCardHtml(maliciousCard, "https://school.aleemaan.edu.ng");
    expect(html).not.toContain("<script>alert('xss')</script>");
    expect(html).toContain("&lt;script&gt;alert(&#039;xss&#039;)&lt;/script&gt;");
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  // Task 0072: the downloaded card carries what the school wrote and nothing else, as the on-screen card does.
  test("names the principal beside the principal's remark, as the screen card does", () => {
    const html = generateReportCardHtml(mockCard, "https://school.aleemaan.edu.ng");
    expect(html).toContain("Principal's Remark (Dr. A. Rahman)");
  });

  test("an unwritten remark is a dash, never a sentence made up in the teacher's or the principal's name", () => {
    const html = generateReportCardHtml(
      { ...mockCard, school: { ...mockCard.school, principal: null }, remarks: { teacher: null, principal: null } },
      "https://school.aleemaan.edu.ng",
    );
    expect(html).not.toContain("Satisfactory academic performance");
    expect(html).not.toContain("Promoted/Advanced");
    expect(html).toContain("<p>—</p>");
    expect(html).toContain('<p style="margin-bottom: 0;">—</p>');
    // with no principal on file the heading carries no empty brackets
    expect(html).toContain('<h3 style="margin-top: 12px;">Principal\'s Remark</h3>');
  });
});
