// The sample report card a template preview draws (task 0160), CLIENT-SAFE and pure: the same shape a pupil's card has, marked `blank`, so the real card components draw it with every
// score, total, grade, position and remark left empty. Nothing here reads a pupil.

import type { Card } from "@/components/results/ReportCard";
import { SHEET_SUBJECTS, isArabicSheet } from "@/lib/results/arabic-sheet";

export type SampleSubject = { id: string; name: string; arabicText?: string | null };

export type SampleInput = {
  school: Card["school"];
  branch: Card["branch"];
  /// Null when the template has no class to show.
  classOf: Card["class"];
  period: Card["period"];
  subjects: readonly SampleSubject[];
  /// What each subject is marked out of.
  totalMax: number;
  /// The CAs of the scheme the card is drawn with, so a template that shows each CA has its headings in the sample (task 0183). Empty or left out: none.
  caParts?: { name: string; max: number }[];
  traits: { id: string; title: string; showSign: boolean; traits: { id: string; name: string }[] }[];
  legend: Card["legend"];
  layout: NonNullable<Card["layout"]>;
};

/// What the preview shows where a template names no class, or a school template (which has no subjects of its own). The Arabic sheets show their paper's own first subjects.
export function sampleSubjects(layoutCode: string): SampleSubject[] {
  const names = isArabicSheet(layoutCode)
    ? SHEET_SUBJECTS[layoutCode].slice(0, 8).map(([english]) => english)
    : ["English Language", "Mathematics", "Basic Science", "Social Studies", "Civic Education", "Computer Studies"];
  return names.map((name, i) => ({ id: `sample-${i + 1}`, name }));
}

export function sampleCard(input: SampleInput): Card {
  return {
    blank: true,
    school: input.school,
    branch: input.branch,
    student: { id: "sample", name: "Sample Pupil", admissionNo: "SAMPLE", gender: "", dateOfBirth: null },
    class: input.classOf,
    period: input.period,
    subjects: input.subjects.map((s) => ({
      subjectId: s.id,
      name: s.name,
      arabicText: s.arabicText ?? null,
      caTotal: 0,
      ...(input.caParts?.length ? { parts: input.caParts.map((p) => ({ name: p.name, max: p.max, score: 0 })) } : {}),
      exam: 0,
      total: 0,
      max: input.totalMax,
      percent: 0,
      gradeLetter: "",
      gradeRemark: "",
      status: "DRAFT",
      verificationToken: null,
    })),
    traits: input.traits.map((g) => ({ ...g, traits: g.traits.map((t) => ({ id: t.id, name: t.name, rating: null })) })),
    summary: {
      subjectCount: input.subjects.length,
      totalScore: 0,
      totalMax: input.subjects.length * input.totalMax,
      average: null,
      position: null,
      classSize: null,
    },
    remarks: { teacher: null, principal: null },
    legend: input.legend,
    allPublished: false,
    preview: false,
    signatures: null,
    layout: {
      ...input.layout,
      // A sample must not look like an issued card: no verification links.
      options: { ...input.layout.options, verifyLinks: false },
    },
  };
}
