import { test, expect } from "@playwright/test";
import {
  NAV,
  PHONE_TAB_SLOTS,
  QUESTION_BANK_HREF,
  SECTIONS,
  groupNav,
  navFor,
  phoneNav,
  sectionOfPath,
  type PageOverrides,
} from "@/components/shell/nav";
import {
  SIDEBAR_COOKIE,
  parseFoldedSections,
  parseSidebarCollapsed,
  serializeFoldedSections,
  serializeSidebarCollapsed,
} from "@/lib/shell-prefs";

// The sidebar's list in sections (task 0042). `NAV` is the one list; these tests pin how it is grouped for each kind of person,
// that the phone's tab bar still comes out of the same list in the same order, and how the two remembered choices are read.

const labels = (items: { label: string }[]) => items.map((item) => item.label);
const IDS = SECTIONS.map((section) => section.id);

const admin = () => navFor(true, false);
const superAdmin = () => navFor(true, true);
const teacher = () => navFor(false, false, true, true);
const otherStaff = () => navFor(false, false, false, true);
const pagesOf = (over: Partial<PageOverrides>): PageOverrides => ({ included: {}, excluded: {}, ...over });
const otherStaffReviewer = () => navFor(false, false, false, true, pagesOf({ included: { [QUESTION_BANK_HREF]: true } }));

test.describe("groupNav: sections for each kind of person", () => {
  test("a school-wide administrator sees Overview on its own, then four sections with every page in its section", () => {
    const groups = groupNav(superAdmin());
    expect(groups.map((group) => group.section?.label ?? null)).toEqual([
      null,
      "Administration",
      "Classroom",
      "Assessment",
      "Communication",
    ]);
    expect(labels(groups[0].items)).toEqual(["Overview"]);
    expect(labels(groups[1].items)).toEqual(["Branches", "Settings", "Academics", "Finance", "Approvals", "Users", "Activity log"]);
    expect(labels(groups[2].items)).toEqual(["Students", "Coursework", "Attendance", "Timetable", "Programs"]);
    expect(labels(groups[3].items)).toEqual(["Results", "Question bank", "Forms"]);
    expect(labels(groups[4].items)).toEqual(["Announcements", "Communication"]);
  });

  test("a branch administrator has no Branches or Settings, and the rest stays where it was", () => {
    const groups = groupNav(admin());
    expect(labels(groups[1].items)).toEqual(["Branch settings", "Academics", "Finance", "Approvals", "Users"]);
  });

  test("a teacher: a section of one entry (Announcements) comes out as a plain link, in its place, with no heading", () => {
    const groups = groupNav(teacher());
    expect(groups.map((group) => group.section?.label ?? null)).toEqual([null, "Classroom", "Assessment", null]);
    expect(labels(groups[3].items)).toEqual(["Announcements"]);
    expect(labels(groups.flatMap((group) => group.items))).toHaveLength(teacher().length);
  });

  test("a member of staff who does not teach sees Overview, Programs, Forms and Announcements only: three single-entry sections, so no heading at all", () => {
    const groups = groupNav(otherStaff());
    expect(groups.every((group) => group.section === null)).toBe(true);
    expect(labels(groups.flatMap((group) => group.items))).toEqual(["Overview", "Programs", "Forms", "Announcements"]);
  });

  test("a member of non-teaching staff who is a question bank reviewer is also offered the Question bank, which makes Assessment a section of two (Question bank, Forms)", () => {
    const groups = groupNav(otherStaffReviewer());
    expect(groups.map((group) => group.section?.label ?? null)).toEqual([null, null, "Assessment", null]);
    expect(labels(groups.flatMap((group) => group.items))).toEqual(["Overview", "Programs", "Question bank", "Forms", "Announcements"]);
  });

  test("`pages` is applied on top of the role: included adds an entry the role does not give, excluded removes one it does, and excluded wins", () => {
    const offered = (items: { label: string }[], label: string) => labels(items).includes(label);
    // included: a member of non-teaching staff gets the Question bank, and nothing else changes
    expect(offered(otherStaff(), "Question bank")).toBe(false);
    expect(offered(otherStaffReviewer(), "Question bank")).toBe(true);
    expect(labels(otherStaffReviewer()).filter((label) => !labels(otherStaff()).includes(label))).toEqual(["Question bank"]);
    // excluded: a teacher, an administrator and a superadmin each lose exactly the page named
    for (const [who, items] of [
      ["teacher", navFor(false, false, true, true, pagesOf({ excluded: { [QUESTION_BANK_HREF]: true } }))],
      ["administrator", navFor(true, false, false, false, pagesOf({ excluded: { [QUESTION_BANK_HREF]: true } }))],
      ["superadmin", navFor(true, true, false, false, pagesOf({ excluded: { [QUESTION_BANK_HREF]: true } }))],
    ] as const) {
      expect(offered(items, "Question bank"), who).toBe(false);
      expect(items.length, who).toBe({ teacher, administrator: admin, superadmin: superAdmin }[who]().length - 1);
    }
    // both: excluded wins
    const both = navFor(
      false,
      false,
      false,
      true,
      pagesOf({ included: { [QUESTION_BANK_HREF]: true }, excluded: { [QUESTION_BANK_HREF]: true } }),
    );
    expect(offered(both, "Question bank")).toBe(false);
  });

  test("`pages` is display only: it can never offer an administrators' or a superadmin's page to someone who is not one, nor a page that is not built yet", () => {
    const everything = Object.fromEntries(NAV.flatMap((item) => (item.href ? [[item.href, true as const]] : []))) as Record<string, true>;
    for (const items of [
      navFor(false, false, true, true, pagesOf({ included: everything })),
      navFor(false, false, false, true, pagesOf({ included: everything })),
    ]) {
      for (const adminsOnly of [
        "Branches",
        "Settings",
        "Branch settings",
        "Academics",
        "Communication",
        "Finance",
        "Approvals",
        "Users",
        "Activity log",
      ]) {
        expect(labels(items), adminsOnly).not.toContain(adminsOnly);
      }
    }
    // a branch administrator who is not a superadmin is still not offered the school-wide pages
    expect(labels(navFor(true, false, false, false, pagesOf({ included: everything })))).not.toContain("Settings");
    // a key that matches no entry, or the odd key of an object, changes nothing
    const noise = { "/nowhere": true, "": true, constructor: true } as Record<string, true>;
    expect(labels(navFor(false, false, false, true, pagesOf({ included: noise, excluded: noise })))).toEqual(labels(otherStaff()));
    expect(labels(navFor(false, false, true, true, pagesOf({ included: noise, excluded: noise })))).toEqual(labels(teacher()));
    // the list itself is never changed by an override
    const before = JSON.stringify(NAV.map((item) => item.href));
    navFor(false, false, false, true, pagesOf({ excluded: everything }));
    expect(JSON.stringify(NAV.map((item) => item.href))).toBe(before);
  });

  test("nothing is lost or repeated: the groups hold exactly the visible entries", () => {
    for (const items of [superAdmin(), admin(), teacher(), otherStaff(), otherStaffReviewer(), navFor(false, false)]) {
      expect(labels(groupNav(items).flatMap((group) => group.items)).sort()).toEqual(labels(items).sort());
    }
  });

  test("an empty list has no groups; an entry with no section is never given a heading", () => {
    expect(groupNav([])).toEqual([]);
    const loose = NAV.filter((item) => !item.section);
    expect(labels(loose)).toEqual(["Overview"]);
    expect(groupNav(loose)).toEqual([{ section: null, items: loose }]);
  });

  test("the phone's More sheet groups a subset the same way (it passes only the entries that live there)", () => {
    const groups = groupNav(superAdmin().filter((item) => item.href && item.inMore));
    expect(groups.map((group) => group.section?.label ?? null)).toEqual(["Administration", "Classroom", "Assessment", "Communication"]);
    expect(labels(groups[2].items)).toEqual(["Question bank", "Forms"]); // Results is a tab, not in the sheet
  });
});

test.describe("the list itself", () => {
  test("every entry with a page belongs to a known section, except Overview", () => {
    for (const item of NAV) {
      if (item.label === "Overview") expect(item.section).toBeUndefined();
      else expect(IDS, item.label).toContain(item.section);
    }
  });

  test("the phone's tab bar is unchanged by sections: the first entries without inMore, in NAV order", () => {
    expect(labels(superAdmin().filter((item) => item.href && !item.inMore))).toEqual(["Overview", "Academics", "Results", "Users"]);
    expect(labels(teacher().filter((item) => item.href && !item.inMore))).toEqual(["Overview", "Results"]);
  });

  test("section ids are unique and are what the cookie stores", () => {
    expect(new Set(IDS).size).toBe(IDS.length);
    expect(IDS).toEqual(["administration", "classroom", "assessment", "communication"]); // Administration first (2026-11-18)
  });
});

test.describe("sectionOfPath", () => {
  test("a page and the pages below it belong to the section of their entry", () => {
    const items = superAdmin();
    expect(sectionOfPath("/students", items)).toBe("classroom");
    expect(sectionOfPath("/students/abc123", items)).toBe("classroom");
    expect(sectionOfPath("/forms/xyz", items)).toBe("assessment");
    expect(sectionOfPath("/users", items)).toBe("administration");
  });

  test("Overview, an unknown path and a page the person has no entry for belong to no section", () => {
    expect(sectionOfPath("/dashboard", superAdmin())).toBeNull();
    expect(sectionOfPath("/account", superAdmin())).toBeNull();
    expect(sectionOfPath("/users", teacher())).toBeNull();
  });

  test("a path that only starts with an entry's letters is not that entry's page", () => {
    expect(sectionOfPath("/studentsx", superAdmin())).toBeNull();
  });
});

test.describe("the remembered choices (cookies) are read strictly", () => {
  test("collapsed only when the cookie says exactly so", () => {
    expect(parseSidebarCollapsed("collapsed")).toBe(true);
    for (const value of [undefined, null, "", "expanded", "Collapsed", "true", "1", "collapsed ", "collapsed,x"]) {
      expect(parseSidebarCollapsed(value), String(value)).toBe(false);
    }
    expect(SIDEBAR_COOKIE).toBe("sidebar");
  });

  test("the two states round-trip", () => {
    expect(parseSidebarCollapsed(serializeSidebarCollapsed(true))).toBe(true);
    expect(parseSidebarCollapsed(serializeSidebarCollapsed(false))).toBe(false);
  });

  test("folded sections: only known ids, each once, in the order of the sections", () => {
    expect(parseFoldedSections("classroom,administration", IDS)).toEqual(["administration", "classroom"]);
    expect(parseFoldedSections("classroom,classroom,classroom", IDS)).toEqual(["classroom"]);
    expect(parseFoldedSections("classroom,<script>,__proto__,constructor,", IDS)).toEqual(["classroom"]);
    expect(parseFoldedSections("Classroom", IDS)).toEqual([]);
    expect(parseFoldedSections("", IDS)).toEqual([]);
    expect(parseFoldedSections(undefined, IDS)).toEqual([]);
    expect(parseFoldedSections(null, IDS)).toEqual([]);
  });

  test("folded sections round-trip, and an empty list is the empty cookie", () => {
    expect(parseFoldedSections(serializeFoldedSections(["assessment", "classroom"]), IDS)).toEqual(["classroom", "assessment"]);
    expect(serializeFoldedSections([])).toBe("");
    expect(serializeFoldedSections(["classroom", "classroom"])).toBe("classroom");
  });
});

test.describe("phoneNav: the bottom bar is filled, not left nearly empty", () => {
  const labels = (items: { label: string }[]) => items.map((i) => i.label);
  test("an administrator already has four pages of their own: nothing is promoted, and More keeps the rest", () => {
    const { tabs, more } = phoneNav(admin());
    expect(labels(tabs)).toEqual(["Overview", "Academics", "Results", "Users"]);
    expect(labels(more)).toContain("Students");
    expect(tabs.length).toBe(PHONE_TAB_SLOTS);
  });
  test("a member of staff who only has Overview of their own gets the free slots filled from More, in the order of the list, and More keeps nothing they could have had", () => {
    const { tabs, more } = phoneNav(otherStaff());
    expect(labels(tabs)).toEqual(["Overview", "Programs", "Announcements", "Forms"]);
    expect(more).toEqual([]);
  });
  test("a teacher has Overview and Results of their own: two slots are filled from More, bar entries keep the order of the list", () => {
    const { tabs, more } = phoneNav(teacher());
    expect(tabs.length).toBe(PHONE_TAB_SLOTS);
    expect(labels(tabs)).toEqual(["Overview", "Students", "Coursework", "Results"]);
    expect(labels(more)).not.toContain("Students");
    expect([...tabs, ...more].sort((a, b) => a.label.localeCompare(b.label))).toEqual(
      teacher()
        .filter((i) => i.href)
        .sort((a, b) => a.label.localeCompare(b.label)),
    );
  });
  test("a page that is not built is never a tab; fewer pages than slots just means a shorter bar", () => {
    const items = [
      { label: "A", href: "/a" },
      { label: "B", href: null, inMore: true },
      { label: "C", href: "/c", inMore: true },
    ] as never[];
    const { tabs, more } = phoneNav(items);
    expect(labels(tabs)).toEqual(["A", "C"]);
    expect(more).toEqual([]);
    expect(labels(phoneNav(items, 1).tabs)).toEqual(["A"]);
  });
});
