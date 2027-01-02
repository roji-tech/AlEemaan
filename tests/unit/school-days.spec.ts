import { expect, test } from "@playwright/test";
import {
  DEFAULT_SCHOOL_DAYS,
  describeSchoolDays,
  isoWeekday,
  resolveSchoolDays,
  withDaysInUse,
} from "../../src/lib/academics/school-days-rules";

// The days of the week a branch holds classes (task 0200), numbered as the timetable numbers them: 1 Monday to 7 Sunday.

test("a branch that has chosen nothing, or whose stored value is damaged, runs Monday to Friday", () => {
  for (const stored of [undefined, null, [], "1,2", [0], [8], [1.5], ["1"], { days: [1] }])
    expect(resolveSchoolDays(stored), JSON.stringify(stored)).toEqual([1, 2, 3, 4, 5]);
  expect(DEFAULT_SCHOOL_DAYS).toEqual([1, 2, 3, 4, 5]);
});

test("a chosen set is read back in week order, without repeats", () => {
  expect(resolveSchoolDays([7, 1, 1, 3])).toEqual([1, 3, 7]);
});

test("a date's day of the week is numbered from Monday", () => {
  expect(isoWeekday("2026-10-12")).toBe(1); // Monday
  expect(isoWeekday("2026-10-17")).toBe(6); // Saturday
  expect(isoWeekday("2026-10-18")).toBe(7); // Sunday
});

test("the days read as a person would say them", () => {
  expect(describeSchoolDays([1, 2, 3, 4, 5])).toBe("Monday to Friday");
  expect(describeSchoolDays([1, 2, 3, 4, 5, 6])).toBe("Monday to Saturday");
  expect(describeSchoolDays([1, 2, 3, 4, 7])).toBe("Sunday to Thursday"); // a week may run over the weekend
  expect(describeSchoolDays([6, 7])).toBe("Saturday and Sunday");
  expect(describeSchoolDays([1, 3, 5])).toBe("Monday, Wednesday and Friday");
  expect(describeSchoolDays([6])).toBe("Saturday");
  expect(describeSchoolDays([1, 2, 3, 4, 5, 6, 7])).toBe("every day of the week");
});

test("a timetable keeps a column for any day that already has a lesson", () => {
  expect(withDaysInUse([1, 2, 3], [7, 2, 7])).toEqual([1, 2, 3, 7]);
  expect(withDaysInUse([6, 7], [])).toEqual([6, 7]);
});
