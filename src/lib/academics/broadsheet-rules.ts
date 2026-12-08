import { averageHundredths, rankAverages } from "@/lib/academics/report-card-rules";
import { gradeFor } from "@/lib/academics/scoring";

// Pure combined-result / broadsheet calculations: no database, no React, safe for server, browser, and unit tests.

export const ALL_TERMS_PERIOD = "ALL";

export type BroadsheetSubject = {
  id: string;
  name: string;
  arabicText: string | null;
};

export type BroadsheetStudent = {
  id: string;
  roll: string;
  name: string;
  arabicText: string | null;
};

export type BroadsheetMark = {
  studentId: string;
  subjectId: string;
  periodId: string;
  total: number;
  max: number;
};

export type BroadsheetGradeBand = {
  min: number;
  max: number;
  letter: string;
};

export type BroadsheetRow = {
  studentId: string;
  roll: string;
  name: string;
  arabicText: string | null;
  scores: Record<string, number | null>;
  total: number | null;
  average: number | null;
  grade: string | null;
  position: number | null;
};

export type BroadsheetData = {
  school: { name: string };
  branch: { id: string; name: string };
  class: {
    group: string;
    arm: string;
    label: string;
    gradeLabel: string | null;
    arabicText: string | null;
    armArabicText: string | null;
  };
  session: { id: string; label: string; arabicText: string | null };
  period: { id: string; label: string } | null;
  bannerLabel: string;
  preview: boolean;
  unpublishedCount: number;
  subjects: BroadsheetSubject[];
  rows: BroadsheetRow[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export const formatBroadsheetScore = (n: number | null): string => (n === null ? "—" : String(round2(n)));

export const formatBroadsheetPercent = (n: number | null): string => (n === null ? "—" : `${round2(n)}%`);

export function broadsheetBannerLabel(period: { label: string } | null, completedTermCount: number, totalTermCount: number): string {
  if (period) return period.label;
  if (completedTermCount <= 0) return totalTermCount === 1 ? "Combined · 1 Term" : `Combined · ${totalTermCount} Terms`;
  return `Completed All ${completedTermCount} ${completedTermCount === 1 ? "Term" : "Terms"}`;
}

export function buildBroadsheetRows(
  students: readonly BroadsheetStudent[],
  subjects: readonly BroadsheetSubject[],
  marks: readonly BroadsheetMark[],
  gradeBands: readonly BroadsheetGradeBand[],
): BroadsheetRow[] {
  const byCell = new Map<string, { total: number; max: number }[]>();
  for (const m of marks) {
    const k = `${m.studentId}|${m.subjectId}`;
    const list = byCell.get(k);
    if (list) list.push({ total: m.total, max: m.max });
    else byCell.set(k, [{ total: m.total, max: m.max }]);
  }

  const prelim = students.map((student) => {
    const scores: Record<string, number | null> = {};
    const scored: { total: number; max: number }[] = [];

    for (const subject of subjects) {
      const entries = byCell.get(`${student.id}|${subject.id}`) ?? [];
      if (entries.length === 0) {
        scores[subject.id] = null;
        continue;
      }
      const subjectTotal = round2(entries.reduce((sum, e) => sum + e.total, 0));
      const subjectMax = round2(entries.reduce((sum, e) => sum + e.max, 0));
      scores[subject.id] = subjectTotal;
      scored.push({ total: subjectTotal, max: subjectMax });
    }

    const total = scored.length > 0 ? round2(scored.reduce((sum, x) => sum + x.total, 0)) : null;
    const avgHundredths = scored.length > 0 ? averageHundredths(scored) : null;
    const average = avgHundredths !== null ? avgHundredths / 100 : null;
    const grade = average !== null && gradeBands.length > 0 ? (gradeFor(gradeBands, average)?.letter ?? null) : null;

    return {
      student,
      scores,
      total,
      avgHundredths,
      average,
      grade,
    };
  });

  const rankedInput = prelim.flatMap((r) => (r.avgHundredths !== null ? [{ id: r.student.id, average: r.avgHundredths }] : []));
  const positions = rankAverages(rankedInput);

  prelim.sort((a, b) => {
    if (a.avgHundredths !== null && b.avgHundredths === null) return -1;
    if (a.avgHundredths === null && b.avgHundredths !== null) return 1;
    if (a.avgHundredths !== null && b.avgHundredths !== null && a.avgHundredths !== b.avgHundredths) {
      return b.avgHundredths - a.avgHundredths;
    }
    if (a.total !== null && b.total !== null && a.total !== b.total) {
      return b.total - a.total;
    }
    return a.student.name.localeCompare(b.student.name, "en", { sensitivity: "base" }) || a.student.roll.localeCompare(b.student.roll);
  });

  return prelim.map((r) => ({
    studentId: r.student.id,
    roll: r.student.roll,
    name: r.student.name,
    arabicText: r.student.arabicText,
    scores: r.scores,
    total: r.total,
    average: r.average,
    grade: r.grade,
    position: positions.get(r.student.id)?.position ?? null,
  }));
}

export function paginateBroadsheetRows<T>(rows: readonly T[], firstPageRows = 16, nextPageRows = 20): T[][] {
  if (rows.length === 0) return [[]];
  const pages: T[][] = [];
  pages.push(rows.slice(0, firstPageRows));
  for (let i = firstPageRows; i < rows.length; i += nextPageRows) {
    pages.push(rows.slice(i, i + nextPageRows));
  }
  return pages;
}
