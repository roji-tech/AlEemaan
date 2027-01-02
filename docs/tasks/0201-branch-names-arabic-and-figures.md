# 0201: Branch codes, Arabic branch names, and figures on the branch page

- **Status:** in progress
- **Requested:** 2027-01-02 by the maintainer
- **Branch:** `claude/branch-menu-and-arabic`, from `dev`

## 1. What was asked

1. The row menu on Branches shows two icons beside each option.
2. The default branches are named General Primary (`GENPRI`), General Secondary (`GENSEC`), Arabiyyah Primary (`ARBPRI`) and Arabiyyah Secondary (`ARBSEC`), "both in the code for future and on the sites".
3. Branches have an Arabic name.
4. A choice of whether the Arabic or the English text leads, "not just for branches, but for others as well".
5. More statistics on the single-branch page, with graphs and cards.

## 2. Decisions

- **D1. Icons.** `ActionsMenu` draws each action's icon tile, so a label carries words only.
- **D2. Default branches.** `SchoolProfile.setup.branches` is a list of `{ name, code? }`. Setup writes the code when the school gives one; without one the database trigger makes it, as before. AlIhsan's one branch is unchanged.
- **D3. Arabic in a name.** The app suggests two terms a year to an Arabic branch by looking for "arabic" in the name, which "Arabiyyah" does not contain. The test becomes `/arab/i`.
- **D4. The hosted data** (staging and production) was changed on 2027-01-02 by a one-off update, not by a migration: names and codes are the school's data, and no invoice or payment existed in either database. Branches under other names were not touched.
- **D5. Arabic name.** `Branch.arabicText`, optional, the same rules as the other Arabic names (`src/lib/arabic-text.ts`).
- **D6. Which leads.** One switch for the school, **Settings > School Profile > Arabic names** (`names.arabicFirst`, a superadmin, off until switched on, audited), and each branch may keep its own (`Branch.arabicLeads`, null follows the school), set on "New branch" and "Rename". The maintainer, 2027-01-02: "one Arabic switch for the whole school and we can also do individual", read as individual branches. It reorders every on-screen list and page that shows a name in both forms (pupils, staff, classes, subjects, the subject catalogue, subjects awaiting approval, sessions, my classes, a person's file, branches). Printed documents (report cards, broadsheets, the student print page) and dropdown options are unchanged.
- **D7. Figures.** Read on the server for the one branch, superadmin only like the page. No chart library: stat cards, horizontal bars, columns and a meter in HTML, one brand colour, every value written as text.

## 3. Phases

**Phase 1 (this task)**
- [x] A. Row menu icons, with a browser test
- [x] B. Default branch names and codes in code; `/arab/i`
- [x] C. Arabic name and "lead with" on branches: one additive migration, create and edit, branch list and branch page
- [x] D. Figures on the branch page
- [x] Tests, documents

**Phase 2 (added by the maintainer, same day)**
- [x] E. The school's switch and the branch's choice applied to the screens above

**Not done:** printed documents and dropdown options.

## 4. Figures on the branch page

| Figure | Shown as | Counted |
|---|---|---|
| Pupils, staff, classes, subjects, guardians, people with an account | cards | live records of this branch (not archived, not drafts) |
| Pupils by class | bars | active placements in the current session |
| Pupils by gender, staff by kind | bars | live records |
| Attendance | columns, the last 14 days with a roll | present and late over all marked |
| Fees | meter | collected over invoiced, and what is outstanding (Finance's own sums) |

An empty figure says why it is empty rather than drawing an empty chart.

## 5. Release notes for the maintainer

- One additive migration (two columns on `Branch`). The same release carries tasks 0199 and 0200 and their migration `20270102060000_class_school_days`. Old code works with it. Staging runs it on the push to `master`; production needs *Migrate production* with `source=master` **before** the merge into `prod`, because the new code reads the columns.

## 6. Tests (2027-01-02, local)

Type check and lint passed. Unit: 1,873 passed. The API and browser files for setup, branches, activity, invoice numbering, row menus and lists: 180 passed, 10 skipped by design. The other API, browser and HTTPS tests were not run.
