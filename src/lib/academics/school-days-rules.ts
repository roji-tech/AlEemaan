import { getDayName } from "@/lib/timetable/rules";

// The days of the week a branch holds classes (task 0200), numbered as the timetable numbers them: 1 Monday to 7 Sunday. Pure, so the server and the screens share it.

export const DEFAULT_SCHOOL_DAYS: readonly number[] = [1, 2, 3, 4, 5];

const WEEK = [1, 2, 3, 4, 5, 6, 7];
const isDayNumber = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 7;

/// The chosen days in week order, without repeats. Anything that is not a non-empty list of day numbers reads as Monday to Friday.
export function resolveSchoolDays(stored: unknown): number[] {
  if (!Array.isArray(stored) || stored.length === 0 || !stored.every(isDayNumber)) return [...DEFAULT_SCHOOL_DAYS];
  return WEEK.filter((day) => stored.includes(day));
}

/// The day of the week of a `YYYY-MM-DD` date, counted in UTC, from Monday = 1.
export const isoWeekday = (date: string): number => ((new Date(`${date}T00:00:00.000Z`).getUTCDay() + 6) % 7) + 1;

/// The days a class is held: its own when it has them, else its branch's.
export const classSchoolDays = (own: readonly number[], branch: readonly number[]): readonly number[] => (own.length > 0 ? own : branch);

/// The school days together with any other day that already has something on it, so nothing is hidden.
export const withDaysInUse = (schoolDays: readonly number[], used: readonly number[]): number[] =>
  WEEK.filter((day) => schoolDays.includes(day) || used.includes(day));

/// "Monday to Friday", "Sunday to Thursday", "Saturday and Sunday", "every day of the week".
export function describeSchoolDays(days: readonly number[]): string {
  const chosen = resolveSchoolDays(days);
  if (chosen.length === 7) return "every day of the week";
  // One unbroken run may cross the weekend: its first day is the one whose day before is not chosen.
  const starts = chosen.filter((day) => !chosen.includes(day === 1 ? 7 : day - 1));
  if (chosen.length >= 3 && starts.length === 1)
    return `${getDayName(starts[0])} to ${getDayName(((starts[0] + chosen.length - 2) % 7) + 1)}`;
  const names = chosen.map(getDayName);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
