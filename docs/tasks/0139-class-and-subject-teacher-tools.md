# 0139: What class and subject teachers may see and do

- **Period / Focus:** 2026-12-02 (staff access by class)
- **Status:** In Progress
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/class-teacher-tools`
- **Started:** 2026-12-02 UTC
- **Ended:** —
- **Duration:** —

> **How to tick:** change `[ ]` to `[x]`. The table shows the characters, not a clickable box.

---

## 1. Objective

A member of staff sees the pupils of their own classes (unless the school opens the whole branch to them), has a page for each class they are class teacher or subject teacher of, and does their class work from it.

## 2. Context & Related Docs

Asked for by the maintainer, 2026-12-02, from the production staff portal:

- "for staff, I want them to only display all student if the superadmin or admin turn on the settings for staffs to view all students else, they should only view the students of the class they are a subject teacher of or a class where they've been assigned as claas teacher"
- "A class teahcer should be able to input scores if the superadmin/admin allows it in settings"
- "in the overview page for staff, I want them to see classes they are assigned as class teacher or subject teacher, they should be able to click and it should take them to a page where they can do almost everything assigned to them"
- "a class teacher should be able to select and add the subjects offered by his class if the admin/suoeradmin allows it, it should be allowed by default"
- Questions: how to assign a subject teacher; why Results is empty for a class teacher (answer: only subject assignments open mark entry).
- Added the same day: "some kind of stats in the overview page of staffs depending on their role" (results entered or ready, session and current term, next holiday, department, subjects taught with their classes, the branch's assessment and grading), and "carefuully plan all these and make sure there are no gaps in both architecture and UI/UX".
- Added the same day: the Classes list's "none needed arms" to be shorter and more professional: it now reads **No arms**.
- Added later: "FIX" (the findings left open): a teacher's own subject scheme was approved and then never used.
- Added the same day: a class teacher adds a subject from the school's subject catalogue when allowed (allowed by default); the Results page shows the grading in use and offers only classes the person has access to; archived things can be brought back; subject teachers are assigned from the Classes and Subjects tabs (a window); a list's search box is kept in the page address; "search for gaps and bugs".

### Settings (per branch; that branch's administrator or a superadmin; every change audited; no migration, `SettingValue`)

| Key | Default | When on |
| --- | --- | --- |
| `staff.viewAllPupils` | **off** | Every member of staff of the branch sees every pupil of it |
| `classTeacher.enterMarks` | **off** | A class teacher enters marks for every subject their class studies |
| `classTeacher.addSubjects` | **on** | A class teacher adds branch subjects to their class |
| `classTeacher.addFromCatalogue` | **on** | ... and may take one from the school's subject catalogue (only while the one above is on) |

Shown on Settings (superadmin, every branch) and on Academics > Staff (the branch chosen).

### Who sees which pupil (enforced by the server)

- Administrators of the branch and superadmins: all, as before.
- Other staff, setting off: live pupils with an active place, in the active session, in an arm the person is class teacher of or teaches a subject to. Someone with no such arm sees none.
- A place is a link to the arm, or an older record that only names the class and arm (`placedIn`, the register's rule too). Class counts and mark sheets use linked places only, as before.
- Applies to: the Students list and one pupil's record, the top-bar search, a class's roster, report cards and their ratings sheet, and a pupil's attendance history. A results approver keeps reading rosters and report cards inside their approval scope. Someone with an attendance grant keeps the attendance history of that arm's pupils.
- The attendance register (both endpoints) gives and takes only the pupils of the arms the person is class teacher of or holds a grant for.
- Coursework hand-ins and quiz attempts: administrators and whoever set the work see all; other staff see those of pupils they may read, and may mark only those. The window says how many are left out.
- A question paper can be printed with a pupil's name only for a pupil the person may read.
- Unchanged, because an administrator grants them explicitly or they follow who made the work: form marking and results (creator, administrator or grant), programs, department review, results approval.

### Decisions

- Subjects belong to a class, not an arm, so what a class teacher adds applies to every arm of the class. A class teacher can only **add**; removing and reordering stay with administrators.
- A class teacher picks from the branch's subjects and, with the catalogue switch, from the school's catalogue (which gives the branch the subject once; a same-name subject is never duplicated). Creating a new subject stays with administrators.
- Mark entry by a class teacher changes nothing else: results are submitted by whoever entered them, and approved and published as before.

### Overview (staff), top to bottom

1. **Figures** (teaching staff with a class or subject): classes, subjects, pupils, and this term's marks as entered of expected (pupils in the arm times subjects the person may enter), with how many are drafts, waiting for approval, and approved or published.
2. **My classes**: one card per arm: class teacher and/or subjects taught, pupils, marks entered. Opens the class page. A teacher with none is told who can give them one.
3. **My subjects**: each subject with the classes it is taught to, as links.
4. **Branches** (everyone): role, active session, current term with days left, next holiday (the next school break; "On break now"), departments (and head) when the branch uses them.
5. **Assessment and grading**: for the classes the person teaches, the parts and marks of the scheme and the grade bands that apply, grouped where classes share them; for staff with no class, the branch's default. Read only.

Administrators keep their overview and also get 1 to 3 when they teach.

### Class page `/my-classes/[armId]`

For that arm's class teacher, subject teachers and the branch's administrators; anyone else gets "not found". Header (class, branch, my role); **Subjects** (teacher(s), marks entered and status, "Enter marks" where allowed, "Add subjects" where allowed); **Pupils** (name, Arabic name, admission number); links to attendance (if the person keeps that register), report cards, timetable and coursework; this class's assessment and grading.

### Other screens

- **Results:** opens on the class and subject a link names; says why a teacher has nothing to enter; the report card picker offers only classes the person may read; "Grading in use" under Enter marks and Review is loaded for the chosen branch (`GET /api/v1/academics/result-sheets/grading`).
- **Subject teachers:** a window from each class or arm (its subjects) and from each subject (the classes that study it), plus "Assign teacher" on the class page. All use the existing staff assignment API.
- **Archived:** classes, arms and subjects had no way back; each list now has "Archived (n)" with Restore, and a named arm has "Archive arm" in its edit window. An arm with pupils this session cannot be archived.
- **Search in the address:** `?q=` on Students, Classes, Subjects, Catalogue, Departments, Staff, Users and Guardians. One box owns it at a time; changing tab drops it.

### A teacher's own subject scheme (open-items P2e, now applied to marking)

- It beats the class's scheme for the arms its teacher marks the subject in (assigned teachers; with none, the class teacher while class teachers enter marks). Two assigned teachers with different schemes: neither applies.
- Approved first, else the newest waiting for approval (usable at once; marks under it cannot be published until approved). Rejected, drafts and stopped ones are never used.
- **A sheet with marks keeps the scheme they were entered under**, so nothing is worked out again and one sheet is never marked two ways; the screen names the scheme that waits.
- A waiting scheme gets its `AssessmentScheme` row with the first mark (`AssessmentSchemeDraft.approvedSchemeId` points at it); approval takes that row over. Publishing refuses any scheme a draft points at that is not approved.
- Once marks stand on it its parts cannot change. Its teacher, or an administrator, can **stop using** an approved one. A result template and "make default" cannot take it up.
- Where: `lib/academics/subject-schemes.ts`; shown on the sheet, the teacher's panel and the grading cards.

### One place for each rule

| Question | Place |
| --- | --- |
| What may staff and class teachers do here | `lib/academics/staff-permissions.ts` |
| Who teaches what | `lib/academics/teaching.ts` |
| Which pupils may this person read | `lib/students/visibility.ts` |
| Which scheme and scale does a class use | `lib/academics/marks-setup.ts` (taken out of mark entry, which now uses it) |
| May they enter these marks | `mayEnterResults` (unchanged place) |

Pages only draw; every API they call decides again.

### Gap check

- **Every staff read of pupils by name** was listed from the code (each API route open to non-administrators). Exports, guardians, standing, scholarships, finance and access codes are administrators only already.
- **Behaviour change on release:** the setting is off, so staff who are not administrators stop seeing the whole branch at once; non-teaching staff see no pupils unless the setting is on. Both are said on the Students page.
- **Behaviour change on release:** a subject scheme a teacher already had approved starts applying to mark sheets with no marks yet.
- **Classes with no subjects** (many today): mark entry and subject assignment have nothing to offer. The class page and the Results page say so, and the class teacher can add subjects (setting on by default).
- **Staff record not linked to a sign-in:** nothing can be theirs. The Overview's empty state names it.
- **No active session or current term:** pupils and marks cannot be counted; said in place of the figure.
- **Phone and keyboard:** the shared list and card kit, 44 px targets, axe on desktop and phone.
- **Days** are counted on the school's calendar day (school time zone).

## 3. Work Breakdown

### Gap search (asked for during the work)
- [x] Attendance register holes (below)
- [x] Coursework hand-ins, quiz attempts, printed recipient name
- [x] Search boxes fighting over the address on Users > Staff and Users > Guardians

### Rules and data
- [x] The four branch settings, their API and audit
- [x] Who teaches what (one place), pupil visibility, applied to every read above
- [x] Class teacher mark entry; class teacher adds subjects

### Screens
- [x] Settings panel (Settings and Academics > Staff)
- [x] Overview: figures, my classes, my subjects, branches, assessment and grading
- [x] Class page
- [x] Results and attendance: preselection from the class page; Results says why it is empty
- [x] Students: says whose pupils are shown
- [x] Classes list: "No arms"
- [x] Results grading and class lists; subject teacher windows; Archived and Restore; search in the address

## 4. Unified Verification & Quality Gates

- [ ] Typecheck, lint, format
- [ ] Production build
- [ ] Unit, API and browser tests for the new behaviour
- [ ] Existing suite

## 5. Notes, Findings & Deviations

**Why Results was empty for a class teacher:** only a subject assignment opened mark entry, and the classes also had no subjects.

**Holes found and closed (all older than this task unless said):**

1. `/api/v1/attendance` (the older endpoint) let any teacher read or mark any class of the branch.
2. `/api/v1/academics/attendance` skipped its check when a class was named without an arm, returning every arm.
3. Marking while naming your own arm accepted pupils of any other arm.
4. Any teacher could open any assignment's hand-ins, with names and grades, and mark them.
5. (New in this task, caught before release) Users > Staff and Users > Guardians had two search boxes rewriting `?q=` against each other.
6. (New in this task) The arm filter on Students offered arms that are not the teacher's.

7. A teacher's own subject scheme was approved and then ignored by marking (above).
8. Work could be recorded for any pupil of the branch by id: now only for a pupil the person may read, or for work they set (a creation is audited, so this also works for someone with no staff record).
9. Approving a teacher's scheme whose name another live scheme had failed with a server error; it now takes the next free name.
10. A teacher's shared scheme draft could be read, by id, from another branch.
11. (New in this task, caught by the existing suite) A pupil whose older record names the class without linking it: the register showed them, while the list, the record and the attendance history refused the teacher.

**Found and not changed:**

- Coursework and Timetable class lists are not narrowed to a teacher's classes.
- Coursework materials and quizzes say "Delete"; they have no archive list.
- Coursework made before this change by someone with no staff record has no recorded setter: its hand-ins show to administrators and the pupils' teachers.
- `resolveEffectiveScheme` in `lib/settings/approvals.ts` has no caller; left in place.

## 6. Output & Deliverables

- **Docs:** this file, `docs/components/school-app.md`
