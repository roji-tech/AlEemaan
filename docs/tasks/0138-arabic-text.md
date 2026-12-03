# 0138: Arabic names beside the English ones

- **Period / Focus:** 2026-12-02 (Arabic text for names)
- **Status:** Completed (in production)
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/arabic-text` · #381 and #382 into `dev`, #383 `master`, #384 `prod`
- **Started:** 2026-12-02 UTC
- **Ended:** 2026-12-02 UTC
- **Duration:** within the day

> **How to tick:** change `[ ]` to `[x]`. The table shows the characters, not a clickable box.

---

## 1. Objective

The school can store an optional Arabic name beside the English one for subjects (and the subject catalogue), classes and arms, academic sessions, staff and pupils, import it from a file, see it, and have it printed on the Arabic report sheets.

## 2. Context & Related Docs

- Asked for by the maintainer, 2026-12-02: "we need to be able to accomodate arabic text for classes, subject, academic sessions, staff and student names", "so we can store the arabic name too", and the field name `arabicText`.
- The existing name boxes already accept Arabic letters. What was missing is a second place for it.
- Follows 0137 (the Arabic report sheets), which printed subjects' Arabic names from a built-in list only.

### Decisions

- One nullable column `arabicText` on `AcademicSession`, `ClassGroup`, `ClassArm`, `Subject`, `SubjectCatalog`, `StaffRecord` and `StudentRecord`. Additive: no existing row changes.
- One value per record, written as it should print (a person's whole name, not first and last parts).
- Optional everywhere. Up to 120 characters; control characters and text-direction overrides are refused.
- A branch subject with none of its own shows its catalogue entry's, so one upload to the catalogue covers every branch.
- On the report sheet the stored text wins. Where it is one of the paper's own wordings for that subject (on any level), the level's own wording is printed (Theology, Reading and Literature differ by level).
- Terms are not given a column (a term is a numbered period, not a name the school types).

## 3. Work Breakdown

### Data and rules
- [x] Migration (nullable columns only) and schema
- [x] One shared field rule, used by forms, routes and bulk import
- [x] Subjects, catalogue, classes, arms, sessions, staff, pupils: create, update, read, audit

### Screens and files
- [x] "Arabic name" box (right to left) on each form
- [x] Shown beside the name on each list; search finds pupils, staff and subjects by it
- [x] Bulk import and export column for subjects, catalogue, classes, pupils and staff

### Report sheet
- [x] Pupil, class, session and subjects print their Arabic text

## 4. Unified Verification & Quality Gates

- [x] Typecheck, lint, format
- [x] Production build
- [x] Unit, API and browser tests for the new behaviour
- [x] Full existing suite on the touched areas

## 5. Notes, Findings & Deviations

- **Not covered:** term names and grade remarks stay English; guardians, sections, departments and branches have no Arabic name; an arm's Arabic name is typed on screen, not imported (the class's is imported); a staff member's is stored and listed but printed on no card; only the Arabic report sheets print Arabic names.
- **Not tested:** no print on real paper; the Arabic wording has not been proofread by an Arabic reader.
- **Found on the way (not caused by this task):** `tests/api/progress-records.spec.ts` counted an entry dated two days back in "this month", so it failed on the 1st and 2nd of any month. Fixed in the test.
- **Release:** the migration only adds empty columns. The app reads them, so "Migrate production" is run straight after the merge into `prod`.
- **Verification at release:** the first full unit and API run was 3603 passed, 16 failed: 14 were tests that pin the export columns or the report card's class details (updated), 1 the month-boundary defect above, 1 a two-step sign-in test that appears to depend on the 30-second code window. The maintainer asked for the release on 2026-12-02 BEFORE the rerun and the browser tests had finished ("do this now, rectify later if error").
- **Release fault:** #381 went into `dev` with two unit tests failing: invisible direction characters written literally (the source-hygiene check scans only tracked files, so the local run missed the new ones), and one export expectation without the new column. Fixed in #382 before `master`.
- **After the release:** the rerun and the browser tests (desktop and phone: arabic-text, arabic-report-sheet, staff-bulk, staff-sign-in-transfer, academics-structure, students-screen, subject-catalog, academic-sessions) ended 294 passed, 1 skipped, 1 failed, that one being the export expectation as it stood before #382. The two-step sign-in test passed. The rest of the browser suite was not run.
- **Production:** migration applied by run 46881305820 ("Database schema is up to date!"); Vercel deployment and the checks on `prod` (dc577fc) succeeded.

## 6. Output & Deliverables

- **Docs:** this file, `docs/components/school-app.md`
