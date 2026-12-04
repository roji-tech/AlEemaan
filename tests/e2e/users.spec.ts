import { test, expect } from "../support/fixtures";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { Permission } from "@prisma/client";
import { BRANCH_NAMES, Role, createUser, db, resetDatabase, seedInstance, uniqueEmail, type TestUser } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { waitForMail, tokenFrom, mailAfterGrace } from "../support/outbox";
import { signInThroughUi, rowAction, hasRowAction, openInvitationsTab, clickAction, openMenu } from "./helpers";

// The Users page in a real browser, desktop and phone (domain-implementation-plan.md, "Build design — Users pages and invitations"): the
// people, their filters and paging, inviting, changing role/branch, deactivating and reactivating, and the pending invitations.
// Every test starts from an empty database, so "N people" is exact.

let admin: TestUser;
let branches: { id: string; name: string }[];

// The filters live behind the "Filters" button beside Search; opening it twice would close it, so this opens it only when it is closed.
async function openFilters(page: Page) {
  const button = page.getByRole("button", { name: /^Filters/ });
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
}

test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
  branches = await db.branch.findMany({ orderBy: { createdAt: "asc" } });
});

const heading = (page: Page) => page.getByRole("heading", { level: 1, name: "Users" });
const row = (page: Page, text: string | RegExp) => page.getByRole("listitem").filter({ hasText: text });
const dialog = (page: Page) => page.getByRole("dialog");
// Toasts stack, so the one that just appeared is the last.
const notice = (page: Page) => page.getByRole("status").filter({ hasText: /\S/ }).last();

async function signedInAdmin(page: Page, name = "Amina Yusuf") {
  admin = await createUser({ name, role: Role.ADMIN });
  await signInThroughUi(page, admin);
  await page.goto("/users");
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(/^\d+ (person|people)/)).toBeVisible(); // the list has loaded
}
async function member(role: Role, name: string, branch = 0) {
  const user = await createUser({ name });
  const m = await db.membership.create({ data: { userId: user.id, branchId: branches[branch].id, role } });
  return { ...user, membershipId: m.id };
}

test.describe("the page", () => {
  test("an administrator sees the people — themselves marked 'You' with no actions — and the empty invitations section", async ({
    page,
  }) => {
    const tola = await member(Role.TEACHING_STAFF, "Tola Teacher", 1);
    await signedInAdmin(page);
    await expect(page).toHaveTitle(/Users/);
    await expect(page.getByText("2 people")).toBeVisible();
    const mine = row(page, "Amina Yusuf");
    await expect(mine).toContainText("You");
    await expect(mine).toContainText("Administrator");
    await expect(mine).toContainText("All branches");
    await expect(mine.getByRole("button")).toHaveCount(0); // nobody changes themselves here
    const theirs = row(page, "Tola Teacher");
    await expect(theirs).toContainText("Teaching staff");
    await expect(theirs).toContainText(BRANCH_NAMES[1]);
    await expect(theirs).toContainText(tola.email);
    await expect(theirs.getByRole("button", { name: "Actions for Tola Teacher" })).toBeVisible();
    expect(await hasRowAction(page, "Change role or branch for Tola Teacher")).toBe(true);
    expect(await hasRowAction(page, "Deactivate Tola Teacher")).toBe(true);
    await openInvitationsTab(page);
    await expect(page.getByText("No invitations are waiting.")).toBeVisible();
  });

  test("the nav entry is a real link to the page, and it is marked current there", async ({ page }) => {
    await signedInAdmin(page);
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Users" })).toHaveAttribute("aria-current", "page");
    await page.goto("/dashboard");
    await nav.getByRole("link", { name: "Users" }).click();
    await expect(page).toHaveURL(/\/users$/);
  });

  test("anyone who is not an administrator gets the access-denied view and none of the data", async ({ page }) => {
    const teacher = await member(Role.TEACHING_STAFF, "Tola Teacher");
    const pat = await member(Role.PARENT, "Pat Parent");
    await signInThroughUi(page, teacher);
    await page.goto("/users");
    await expect(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.getByText("Pat Parent")).toHaveCount(0);
    await expect(page.getByText(pat.email)).toHaveCount(0); // (their OWN address is in the shell's account menu, so it is another person's that proves it)
    await expect(page.getByRole("button", { name: "Invite someone" })).toHaveCount(0);
  });

  test("search narrows the list as you type (waiting for a pause), filters combine, 'Clear filters' resets, and an empty result says so", async ({
    page,
  }) => {
    await member(Role.TEACHING_STAFF, "Tola Teacher", 0);
    await member(Role.PARENT, "Pat Parent", 1);
    await signedInAdmin(page);
    await expect(page.getByText("3 people")).toBeVisible();
    await page.getByLabel("Search").fill("tola");
    await expect(page.getByText("1 person match")).toBeVisible();
    await expect(row(page, "Pat Parent")).toHaveCount(0);
    await page.getByLabel("Search").fill("");
    await expect(page.getByText("3 people")).toBeVisible();
    await openFilters(page);
    await page.getByLabel("Role", { exact: true }).selectOption("PARENT");
    await expect(page.getByText("1 person match")).toBeVisible();
    await expect(row(page, "Pat Parent")).toBeVisible();
    await openFilters(page);
    await page.getByLabel("Role", { exact: true }).selectOption("");
    await openFilters(page);
    await page.getByLabel("Branch", { exact: true }).selectOption({ label: BRANCH_NAMES[0] });
    await expect(row(page, "Tola Teacher")).toBeVisible();
    await expect(row(page, "Pat Parent")).toHaveCount(0);
    await page.getByLabel("Search").fill("zzz-no-one");
    await expect(page.getByText("No one matches these filters.")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await expect(page.getByText("3 people")).toBeVisible();
    await expect(page.getByLabel("Role", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Branch", { exact: true })).toHaveValue("");
  });

  test("the Access filter lists only the people who read form results, each carrying the tag, and 'Clear filters' resets it", async ({
    page,
  }) => {
    const clerk = await member(Role.NON_TEACHING_STAFF, "Chidi Clerk", 0);
    await member(Role.TEACHING_STAFF, "Tola Teacher", 0);
    await db.membership.update({ where: { id: clerk.membershipId }, data: { permissions: [Permission.CAN_VIEW_FORM_RESULTS] } });
    await signedInAdmin(page);
    await expect(page.getByText("3 people")).toBeVisible();
    await openFilters(page);
    await page.getByLabel("Access", { exact: true }).selectOption("formResults");
    await expect(page.getByText("1 person match")).toBeVisible();
    await expect(row(page, "Chidi Clerk")).toContainText("Reads form results");
    await expect(row(page, "Tola Teacher")).toHaveCount(0);
    // "Clear filters" only appears when nothing matches, so narrow to no one first.
    await page.getByLabel("Search").fill("tola");
    await expect(page.getByText("No one matches these filters.")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await expect(page.getByText("3 people")).toBeVisible();
    await expect(page.getByLabel("Access", { exact: true })).toHaveValue("");
  });

  test("a long list is paged: Page 1 of 2, Next and Previous, no one repeated", async ({ page }) => {
    // The People list opens as rows, ten to a page (list/grid kit, task 0089): the administrator and twelve parents are two pages.
    for (let i = 0; i < 12; i++) await member(Role.PARENT, `Parent ${String(i).padStart(2, "0")}`, 0);
    await signedInAdmin(page);
    const pages = page.getByRole("navigation", { name: "Pages of people" });
    await expect(pages).toContainText("Page 1 of 2");
    await expect(pages).toContainText("Showing 1 to 10 of 13");
    await expect(pages.getByRole("button", { name: "Previous" })).toBeDisabled();
    await expect(page.getByText("13 people")).toBeVisible();
    const peopleRows = () =>
      page
        .getByRole("listitem")
        .filter({ has: page.getByText(/Parent \d\d|Amina/) })
        .allTextContents();
    const firstPage = await peopleRows();
    await pages.getByRole("button", { name: "Next" }).click();
    await expect(pages).toContainText("Page 2 of 2");
    await expect(pages).toContainText("Showing 11 to 13 of 13");
    await expect(pages.getByRole("button", { name: "Next" })).toBeDisabled();
    const secondPage = await peopleRows();
    expect(secondPage.length).toBeGreaterThan(0);
    expect(secondPage.some((text) => firstPage.includes(text))).toBe(false);
    await pages.getByRole("button", { name: "Previous" }).click();
    await expect(pages).toContainText("Page 1 of 2");
  });

  test("the People list is rows or cards by choice, the choice is remembered, and a card keeps the person's Actions button", async ({
    page,
  }) => {
    await member(Role.TEACHING_STAFF, "Tola Teacher", 1);
    await signedInAdmin(page);
    const people = page.getByRole("list", { name: "People" });
    const toggle = page.getByRole("group", { name: "View" });
    await expect(toggle.getByRole("button", { name: "List view" })).toHaveAttribute("aria-pressed", "true"); // people open as rows
    expect(await people.evaluate((el) => getComputedStyle(el).display)).toBe("block");

    await toggle.getByRole("button", { name: "Grid view" }).click();
    await expect(toggle.getByRole("button", { name: "Grid view" })).toHaveAttribute("aria-pressed", "true");
    expect(await people.evaluate((el) => getComputedStyle(el).display)).toBe("grid");
    await expect(row(page, "Tola Teacher").getByRole("button", { name: "Actions for Tola Teacher" })).toBeVisible();
    await expect(row(page, "Tola Teacher")).toContainText(BRANCH_NAMES[1]);
    expect(await hasRowAction(page, "Deactivate Tola Teacher")).toBe(true); // the same names in a card as in a row

    await page.reload(); // remembered
    await expect(page.getByRole("group", { name: "View" }).getByRole("button", { name: "Grid view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

test.describe("inviting", () => {
  test("Invite someone: the dialog opens on the email field; mistakes are explained in place; sending announces it, lists it, and mails a link", async ({
    page,
  }) => {
    await signedInAdmin(page);
    const trigger = page.getByRole("button", { name: "Invite someone" });
    await trigger.click();
    const d = dialog(page);
    await expect(d.getByRole("heading", { name: "Invite someone" })).toBeVisible();
    await expect(d.getByLabel("Email address")).toBeFocused();

    await d.getByRole("button", { name: "Send invitation" }).click();
    await expect(d.getByText("Enter an email address.")).toBeVisible();
    await expect(d.getByText("Choose a branch.")).toBeVisible(); // a branch is required, and says so where you are looking
    await d.getByLabel("Email address").fill("not-an-address");
    await d.getByRole("button", { name: "Send invitation" }).click();
    await expect(d.getByText("Enter a valid email address.")).toBeVisible();

    const to = uniqueEmail("invitee");
    await d.getByLabel("Email address").fill(to);
    await d.getByLabel("Role").selectOption("PARENT");
    await d.getByLabel("Branch").selectOption({ label: BRANCH_NAMES[1] });
    await d.getByRole("button", { name: "Send invitation" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(notice(page)).toContainText(`Invitation sent to ${to}`);

    await openInvitationsTab(page); // pending invitations are their own tab, not rows among the people
    const pending = row(page, to);
    await expect(pending).toContainText("Parent");
    await expect(pending).toContainText(BRANCH_NAMES[1]);
    await expect(pending).toContainText("invited by Amina Yusuf");
    await expect(pending).toContainText("Expires in 6 days");
    const [mail] = await waitForMail(to);
    expect(mail.text).toContain("accept-invite#token=");
    expect(tokenFrom(mail)).toHaveLength(43);
  });

  test("someone who already belongs to one branch can be invited to another: the link is mailed, and after accepting they appear in both", async ({
    page,
  }) => {
    const tola = await member(Role.TEACHING_STAFF, "Tola Teacher", 0);
    await signedInAdmin(page);
    await page.getByRole("button", { name: "Invite someone" }).click();
    await dialog(page).getByLabel("Email address").fill(tola.email);
    await dialog(page).getByLabel("Role").selectOption("PARENT");
    await dialog(page).getByLabel("Branch").selectOption({ label: BRANCH_NAMES[1] });
    await dialog(page).getByRole("button", { name: "Send invitation" }).click();
    await expect(dialog(page)).toBeHidden();
    await openInvitationsTab(page);
    await expect(row(page, tola.email).filter({ hasText: "invited by" })).toBeVisible();
    const token = tokenFrom((await waitForMail(tola.email))[0]);
    const joined = await api("/api/v1/invitations/accept", { body: { token }, cookie: cookieHeader((await loginAs(tola)).token!) });
    expect(joined.status).toBe(200);
    await page.goto("/users"); // the address remembers which tab was open (?tab=invitations): People is the default tab
    await expect(page.getByText(/^\d+ (person|people)/)).toBeVisible();
    await page.getByLabel("Search").fill("Tola");
    await expect(page.getByText("2 people match")).toBeVisible(); // one row per membership
    await expect(row(page, "Tola Teacher").filter({ hasText: BRANCH_NAMES[0] })).toBeVisible();
    await expect(row(page, "Tola Teacher").filter({ hasText: BRANCH_NAMES[1] })).toBeVisible();
  });

  test("an address that is already a member of that branch is refused where you are looking, and nothing is sent", async ({ page }) => {
    const tola = await member(Role.TEACHING_STAFF, "Tola Teacher");
    await signedInAdmin(page);
    await page.getByRole("button", { name: "Invite someone" }).click();
    await dialog(page).getByLabel("Email address").fill(tola.email);
    await dialog(page).getByLabel("Branch").selectOption({ label: BRANCH_NAMES[0] }); // the branch Tola is already in
    await dialog(page).getByRole("button", { name: "Send invitation" }).click();
    await expect(dialog(page).getByText("That person is already a member.")).toBeVisible();
    await expect(dialog(page)).toBeVisible(); // stays open: fix it and go on
    expect(await db.invitation.count()).toBe(0);
  });

  test("Escape and Cancel close the dialog without sending, and a reopened dialog starts clean", async ({ page }) => {
    await signedInAdmin(page);
    const trigger = page.getByRole("button", { name: "Invite someone" });
    await trigger.click();
    await dialog(page).getByLabel("Email address").fill("half.typed@x.test");
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog(page).getByLabel("Email address")).toHaveValue("");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toBeHidden();
    expect(await db.invitation.count()).toBe(0);
  });

  test("pending invitations: Resend sends a NEW link (the old one dies); Revoke ends it — each announced", async ({ page }) => {
    const to = uniqueEmail("waiting");
    await signedInAdmin(page);
    await page.getByRole("button", { name: "Invite someone" }).click();
    await dialog(page).getByLabel("Email address").fill(to);
    await dialog(page).getByLabel("Branch").selectOption({ label: BRANCH_NAMES[0] });
    await dialog(page).getByRole("button", { name: "Send invitation" }).click();
    await openInvitationsTab(page);
    await expect(row(page, to)).toBeVisible();
    const first = tokenFrom((await waitForMail(to))[0]);

    await clickAction(page, `Resend the invitation to ${to}`);
    await expect(notice(page)).toContainText(`A new invitation was sent to ${to}`);
    const second = tokenFrom((await waitForMail(to, 2))[1]);
    expect(second).not.toBe(first);
    expect((await api("/api/v1/invitations/preview", { body: { token: first } })).status).toBe(400);
    expect((await api("/api/v1/invitations/preview", { body: { token: second } })).status).toBe(200);

    await clickAction(page, `Revoke the invitation to ${to}`);
    await expect(notice(page)).toContainText(`The invitation to ${to} was revoked`);
    await expect(row(page, to)).toHaveCount(0);
    await expect(page.getByText("No invitations are waiting.")).toBeVisible();
    expect((await api("/api/v1/invitations/preview", { body: { token: second } })).status).toBe(400);
  });

  test("several are ticked and resent together; a draft has no tick box", async ({ page }) => {
    const emails = [uniqueEmail("one"), uniqueEmail("two"), uniqueEmail("three")];
    const draft = uniqueEmail("unsent");
    const inThreeDays = new Date(Date.now() + 3 * 86_400_000);
    for (const [i, email] of emails.entries()) {
      await db.invitation.create({
        data: {
          email,
          role: Role.PARENT,
          branchId: branches[0].id,
          sentAt: new Date(),
          tokenHash: String(i + 1).repeat(64),
          expiresAt: inThreeDays,
        },
      });
    }
    await db.invitation.create({ data: { email: draft, role: Role.PARENT, branchId: branches[0].id } });
    await signedInAdmin(page);
    await openInvitationsTab(page);

    const box = (email: string) => page.getByRole("checkbox", { name: new RegExp(`Select the invitation to ${email}`) });
    const bar = page.getByRole("region", { name: "Selected invitations" });
    await expect(row(page, draft)).toBeVisible();
    await expect(box(draft)).toHaveCount(0);
    await expect(bar).toHaveCount(0);

    await page.getByRole("button", { name: "Select all (3)" }).click();
    await expect(bar).toContainText("3 selected");
    await bar.getByRole("button", { name: "Clear" }).click();
    await expect(bar).toHaveCount(0);

    await box(emails[0]).check();
    await box(emails[1]).check();
    await expect(bar).toContainText("2 selected");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await bar.getByRole("button", { name: "Resend 2 invitations" }).click();

    await expect(notice(page)).toContainText("2 invitations sent again");
    await expect(bar).toHaveCount(0);
    await expect(box(emails[0])).not.toBeChecked();
    for (const email of emails.slice(0, 2)) await waitForMail(email);
    expect(await mailAfterGrace(emails[2])).toEqual([]);
  });

  test("an expired invitation says so and offers 'Send again'", async ({ page }) => {
    const to = uniqueEmail("late");
    await db.invitation.create({
      data: {
        email: to,
        role: Role.PARENT,
        branchId: branches[0].id,
        sentAt: new Date(),
        tokenHash: "f".repeat(64),
        expiresAt: new Date(Date.now() - 3_600_000),
      },
    });
    await signedInAdmin(page);
    await openInvitationsTab(page);
    const pending = row(page, to);
    await expect(pending).toContainText("Expired");
    await openMenu(pending, `Actions for ${to}`);
    await expect(pending.getByRole("button", { name: `Resend the invitation to ${to}` })).toHaveText("Send again");
  });
});

test.describe("changing people", () => {
  test("Edit: change role and branch; the list and the person's NEXT request follow; Escape and Cancel change nothing", async ({
    page,
  }) => {
    const tola = await member(Role.TEACHING_STAFF, "Tola Teacher", 0);
    const tolaCookie = cookieHeader((await loginAs(tola)).token!);
    await signedInAdmin(page);
    const actions = row(page, "Tola Teacher").getByRole("button", { name: "Actions for Tola Teacher" });

    await rowAction(page, "Change role or branch for Tola Teacher");
    await expect(dialog(page).getByRole("heading", { name: "Change access for Tola Teacher" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(actions).toBeFocused(); // focus goes back to the Actions button that opened the list
    expect((await db.membership.findFirstOrThrow({ where: { userId: tola.id } })).role).toBe("TEACHING_STAFF");

    await rowAction(page, "Change role or branch for Tola Teacher");
    await dialog(page).getByRole("button", { name: "Save changes" }).click(); // nothing changed → closes, sends nothing
    await expect(dialog(page)).toBeHidden();
    expect(await db.auditLog.count({ where: { targetId: tola.membershipId, action: { startsWith: "MEMBER_" } } })).toBe(0);

    await rowAction(page, "Change role or branch for Tola Teacher");
    await dialog(page).getByLabel("Role").selectOption("NON_TEACHING_STAFF");
    await dialog(page).getByLabel("Branch").selectOption({ label: BRANCH_NAMES[1] });
    await dialog(page).getByRole("button", { name: "Save changes" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(notice(page)).toContainText(`Saved. Tola Teacher is now Non-teaching staff at ${BRANCH_NAMES[1]}.`);
    await expect(row(page, "Tola Teacher")).toContainText("Non-teaching staff");
    await expect(row(page, "Tola Teacher")).toContainText(BRANCH_NAMES[1]);
    const me = await api("/api/v1/auth/me", { cookie: tolaCookie });
    expect(me.json.data.memberships).toEqual([{ branchId: branches[1].id, branchName: BRANCH_NAMES[1], role: "NON_TEACHING_STAFF" }]); // their next request already sees it
  });

  test("Deactivate asks first and says what it does; confirming signs them out at once; Reactivate brings the membership back", async ({
    page,
  }) => {
    const tola = await member(Role.TEACHING_STAFF, "Tola Teacher", 1);
    const tolaCookie = cookieHeader((await loginAs(tola)).token!);
    await signedInAdmin(page);
    expect((await api("/api/v1/auth/me", { cookie: tolaCookie })).status).toBe(200);

    await rowAction(page, "Deactivate Tola Teacher");
    const d = dialog(page);
    await expect(d.getByRole("heading", { name: "Deactivate Tola Teacher?" })).toBeVisible();
    await expect(d).toContainText("They lose access to this branch straight away. If it is their only branch they are signed out as well");
    await expect(d.getByRole("button", { name: "Cancel" })).toBeFocused(); // the SAFE choice has focus, so Enter cannot deactivate
    await d.getByRole("button", { name: "Cancel" }).click();
    expect((await api("/api/v1/auth/me", { cookie: tolaCookie })).status).toBe(200); // cancelled: nothing happened

    await rowAction(page, "Deactivate Tola Teacher");
    await dialog(page).getByRole("button", { name: "Deactivate", exact: true }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(notice(page)).toContainText("Tola Teacher was deactivated. They are signed out and lose access.");
    await expect(row(page, "Tola Teacher")).toHaveCount(0); // the default filter shows active people
    expect((await api("/api/v1/auth/me", { cookie: tolaCookie })).status).toBe(401); // their session is gone

    await openFilters(page);
    await page.getByLabel("Status").selectOption("deactivated");
    const gone = row(page, "Tola Teacher");
    await expect(gone).toContainText("Deactivated");
    await rowAction(page, "Reactivate Tola Teacher");
    await expect(notice(page)).toContainText("Tola Teacher can sign in again.");
    await openFilters(page);
    await page.getByLabel("Status").selectOption("active");
    await expect(row(page, "Tola Teacher")).toContainText(BRANCH_NAMES[1]); // the same role and branch
    const again = await loginAs(tola);
    expect((await api("/api/v1/auth/me", { cookie: cookieHeader(again.token!) })).json.data.memberships).toHaveLength(1);
  });

  test("focus is never stranded on a control that vanished: after deactivating, it lands on the list summary", async ({ page }) => {
    await member(Role.PARENT, "Pat Parent");
    await signedInAdmin(page);
    await rowAction(page, "Deactivate Pat Parent");
    await dialog(page).getByRole("button", { name: "Deactivate", exact: true }).click();
    await expect(row(page, "Pat Parent")).toHaveCount(0);
    await expect(page.getByText(/^1 person/)).toBeFocused();
  });

  test("a person deactivated by someone else in the meantime: the Edit that follows is refused with the server's own words", async ({
    page,
  }) => {
    const tola = await member(Role.TEACHING_STAFF, "Tola Teacher", 0);
    await signedInAdmin(page);
    await rowAction(page, "Change role or branch for Tola Teacher");
    await db.membership.update({ where: { id: tola.membershipId }, data: { deactivatedAt: new Date() } }); // another administrator did it while the dialog was open
    await dialog(page).getByLabel("Role").selectOption("PARENT");
    await dialog(page).getByRole("button", { name: "Save changes" }).click();
    await expect(dialog(page).getByRole("alert")).toContainText("This person is deactivated. Reactivate them first.");
  });
});

test.describe("superadmins and branch administrators", () => {
  test("a superadmin makes someone a superadmin with their own password: a wrong one is refused in the dialog, the right one adds the badge", async ({
    page,
  }) => {
    await member(Role.TEACHING_STAFF, "Tola Teacher", 1);
    await signedInAdmin(page);
    await expect(row(page, "Amina Yusuf")).toContainText("Superadmin");
    await rowAction(page, "Make superadmin Tola Teacher");
    await dialog(page).getByLabel("Your password").fill("not-the-password-1");
    await dialog(page).getByRole("button", { name: "Make superadmin" }).click();
    await expect(dialog(page)).toContainText("Your password is incorrect.");
    await dialog(page).getByLabel("Your password").fill("correct-horse-battery-9");
    await dialog(page).getByRole("button", { name: "Make superadmin" }).click();
    await expect(notice(page)).toContainText("Tola Teacher is now a superadmin.");
    await expect(row(page, "Tola Teacher")).toContainText("Superadmin");
    await expect(row(page, "Tola Teacher")).toContainText("All branches");
    // and back
    await rowAction(page, "Remove superadmin from Tola Teacher");
    await dialog(page).getByLabel("Your password").fill("correct-horse-battery-9");
    await dialog(page).getByRole("button", { name: "Remove superadmin" }).click();
    await expect(notice(page)).toContainText("Tola Teacher is no longer a superadmin.");
    await expect(row(page, "Tola Teacher")).not.toContainText("Superadmin");
  });

  test("a branch administrator sees only their branch, no controls on an administrator or a superadmin, and no Administrator role to give", async ({
    page,
  }) => {
    const branchAdmin = await createUser({ name: "Bola Branchadmin", role: Role.ADMIN, superAdmin: false }); // branch 0
    await member(Role.TEACHING_STAFF, "Tola Teacher", 0);
    await member(Role.TEACHING_STAFF, "Uche Elsewhere", 1);
    await member(Role.ADMIN, "Sade Superadmin", 0);
    await db.user.update({
      where: { email: (await db.user.findFirstOrThrow({ where: { name: "Sade Superadmin" } })).email! },
      data: { isSuperAdmin: true },
    });
    await signInThroughUi(page, branchAdmin);
    await page.goto("/users");
    await expect(page.getByText(/^\d+ (person|people)/)).toBeVisible();

    await expect(row(page, "Tola Teacher")).toBeVisible();
    await expect(row(page, "Uche Elsewhere")).toHaveCount(0); // another branch: not even listed
    await expect(row(page, "Sade Superadmin").getByRole("button")).toHaveCount(0);
    expect(await hasRowAction(page, "Make superadmin Tola Teacher")).toBe(false); // a branch administrator is not offered it

    await page.getByRole("button", { name: "Invite someone" }).click();
    await expect(dialog(page).getByLabel("Role").locator("option", { hasText: "Administrator" })).toHaveCount(0);
    await expect(dialog(page).getByLabel("Branch").locator("option")).toHaveCount(2); // "Choose a branch" + their own
  });

  test("Branches and Settings are superadmin pages: a branch administrator has no nav entry and gets the access-denied view", async ({
    page,
    isMobile,
  }) => {
    const branchAdmin = await createUser({ name: "Bola Branchadmin", role: Role.ADMIN, superAdmin: false });
    await signInThroughUi(page, branchAdmin);
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Users" })).toBeVisible();
    // On a phone the rarely used pages are in the More sheet, not in the bottom bar.
    if (isMobile) await nav.getByRole("button", { name: "More" }).click();
    const menu = isMobile ? page.getByRole("dialog") : nav;
    await expect(menu.getByRole("link", { name: "Branch settings" })).toBeVisible(); // theirs, since task 0151
    await expect(menu.getByRole("link", { name: "Branches" })).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
    for (const path of ["/branches", "/settings"]) {
      await page.goto(path);
      await expect(page.getByText("You don't have access to this page")).toBeVisible();
      await expect(page.getByText("Only superadmins can")).toBeVisible();
    }
  });
});
