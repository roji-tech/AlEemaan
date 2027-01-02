import { test, expect } from "../support/fixtures";
import { Role, createUser, db, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// "Show Arabic names first" (task 0201): the school's switch reorders the tables, a branch may keep its own choice, and with both off nothing changes.
const clear = () => db.settingValue.deleteMany({ where: { id: "setting:names.arabicFirst" } });
test.beforeAll(async () => {
  await seedInstance();
  await clear();
});
test.afterAll(clear);

test("the school's switch puts the Arabic name first in a table, and a branch can keep English", async ({ page }) => {
  const tag = `N${Date.now().toString(36)}`;
  const branch = await db.branch.create({ data: { name: `${tag} Branch` } });
  await db.studentRecord.create({
    data: {
      branchId: branch.id,
      firstName: tag,
      lastName: "Bello",
      arabicText: "أمينة بلو",
      gender: "FEMALE",
      dateOfBirth: new Date("2014-03-21"),
      admissionNo: tag,
    },
  });
  await signInThroughUi(page, await createUser({ role: Role.ADMIN }));
  const card = page.getByRole("listitem").filter({ hasText: tag });
  const order = async () => {
    const text = await card.innerText();
    return text.indexOf("أمينة بلو") < text.indexOf(`${tag} Bello`) ? "arabic first" : "english first";
  };
  const students = async () => {
    await page.goto(`/students?branch=${branch.id}`);
    await expect(card).toBeVisible();
  };

  await students();
  expect(await order()).toBe("english first");

  await page.goto("/settings?tab=profile");
  const box = page.getByLabel("Show Arabic names first");
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
  await students();
  expect(await order()).toBe("arabic first");

  await db.branch.update({ where: { id: branch.id }, data: { arabicLeads: false } });
  await students();
  expect(await order()).toBe("english first");
});
