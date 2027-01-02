// The figures of one branch's page (task 0201): pure, so every rule is tested without a database.

export const ATTENDANCE_DAYS = 14;

export type Count = { label: string; value: number };
export type AttendanceDay = { date: string; present: number; marked: number };
export type RollRow = { date: Date; status: "PRESENT" | "LATE" | "ABSENT" | "EXCUSED"; count: number };

/// The last days on which a roll was taken, oldest first: who came (present or late) out of everyone marked.
export function attendanceDays(rows: readonly RollRow[], limit = ATTENDANCE_DAYS): AttendanceDay[] {
  const days = new Map<string, AttendanceDay>();
  for (const row of rows) {
    const date = row.date.toISOString().slice(0, 10);
    const day = days.get(date) ?? { date, present: 0, marked: 0 };
    day.marked += row.count;
    if (row.status === "PRESENT" || row.status === "LATE") day.present += row.count;
    days.set(date, day);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-limit);
}

/// A share as a whole percentage; 0 of nothing is 0.
export const percent = (part: number, whole: number): number => (whole > 0 ? Math.round((part * 100) / whole) : 0);

/// Pupils per class in the school's own order of classes; a class name the branch no longer lists goes last, by name.
export function byClassOrder(counts: readonly Count[], order: readonly string[]): Count[] {
  const place = (label: string) => {
    const index = order.indexOf(label);
    return index === -1 ? order.length : index;
  };
  return [...counts].sort((a, b) => place(a.label) - place(b.label) || a.label.localeCompare(b.label));
}
