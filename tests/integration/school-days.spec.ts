import { test, expect } from "@playwright/test";
import { createUser, db, resetDatabase, seedInstance } from "../support/db";
import { schoolDaysOf, setSchoolDays } from "@/lib/academics/school-days-setting";

// A branch's school days in the database (task 0200).

test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
});

test("each branch keeps its own days, and a damaged value reads as Monday to Friday", async () => {
  const home = await seedInstance();
  const other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } } });
  const actor = await createUser();
  await setSchoolDays(home.id, [6, 7], actor.id);
  expect(await schoolDaysOf(home.id)).toEqual([6, 7]);
  expect(await schoolDaysOf(other.id)).toEqual([1, 2, 3, 4, 5]);
  await db.settingValue.updateMany({ where: { branchId: home.id, key: "calendar.schoolDays" }, data: { value: "weekends" } });
  expect(await schoolDaysOf(home.id)).toEqual([1, 2, 3, 4, 5]);
});
