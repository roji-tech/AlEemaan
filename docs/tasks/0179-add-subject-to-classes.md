# Task 0179: Add a subject to classes from the Subjects tab (requested 2026-12-10)

A subject could only be put on a class from the Classes tab, one class at a time, even when the administrator was looking at the subject and it said "No class yet".

## What it does

- Every live subject row on Academics > Subjects has an **Add to classes** button under it (beside "Subject teachers"), for administrators.
- It opens a list of the branch's classes with tick boxes and **Select all**. A class that already studies the subject is shown ticked and cannot be changed.
- **Add** puts the subject on every newly ticked class; the row's "Studied by" count follows.

## Decisions

- **Add only.** Taking a subject off a class stays on the Classes tab: it changes mark sheets and report cards, so it should be done while looking at that class.
- One new route, `POST /api/v1/academics/subjects/[id]/classes { classGroupIds }` (1 to 200), administrators of the subject's own branch (anyone else gets the same 404 as an unknown subject).
- **All or nothing:** an archived subject, or any class that is unknown, archived or of another branch, refuses the whole request and writes nothing, without naming it.
- A class that already studies the subject is left as it is, so pressing twice changes nothing. The subject goes to the end of a class's report-card order (as a class teacher's addition does, task 0139).
- Audited per class (`SUBJECT_OFFERINGS_ADDED`). No migration.

## Verification

Run on 2026-12-10 against the local test database.

- [x] API (`tests/api/subject-add-to-classes.spec.ts`): who may call it, the all-or-nothing refusals, running it twice, report-card order, the audit rows.
- [x] Browser, computer and phone (`tests/e2e/subject-add-to-classes.spec.ts`): from a subject with no class, add it to two classes; the count follows; axe on the dialog; no sideways scroll.
- [x] Type check, lint, formatting, build; unit 1769 passed, API 297 passed, integration 10 passed.
- [x] Browser, 13 related specs on computer and phone: 102 passed, 2 skipped, 1 failed. The failure was a timing fault in `academics-structure.spec.ts` (the test pressed the Archived fold before the list had been read again, which could shut it). With the test fixed, that file passed on computer and phone (13 passed).
- Not run: the whole browser suite.
