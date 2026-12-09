# TASK-0163: Class teachers write their remark; the class broadsheet

- **Built:** 2026-12-08, by the maintainer (commit edb2436f). This note was written afterwards, on 2026-12-09, from the code and its tests.
- **Status:** Live (#433 into master, #434 into prod, 2026-12-08)
- **Release:** no database change. Two new packages for the PDF (see [0164](0164-report-card-history-and-pdf.md)).

## What it does

### 1. A class teacher writes the teacher's remark

- A class teacher of the pupil's arm (in the session the card is for) can write and clear the **teacher's remark** on a report card. Before this, only administrators could write remarks.
- They cannot touch the **principal's remark**. A class teacher's save leaves it as it is. Another arm's class teacher is refused (403).
- Still refused (409) once any of the pupil's results for the term is published.
- Switch **"Class teachers write their remark on report cards"** (`classTeacher.writeRemarks`), per branch, **on by default**. Off: only administrators write.
- A remark is at most **120 characters**, with a counter under the box. It was 500, then 200, then 120 ([0164](0164-report-card-history-and-pdf.md)).

### 2. The broadsheet (combined result of a class)

One class arm, one term or **all terms** of a session, as a table: a row per pupil, a column per subject, then total, average, grade and position.

- **Where:** a **Broadsheet** tab on Results (and the page `/results/broadsheet`); a **Broadsheet** button on the class page.
- **Who:** an administrator of the branch for any arm. A class teacher for their own arm, while the switch **"Class teachers view and download their class broadsheet"** (`classTeacher.viewBroadsheet`) is on (**on by default**). Anyone else: refused.
- **Published results only.** An administrator can switch on **"Preview with results that are not published yet"**; a class teacher cannot (403).
- **Order and numbers:**
  - Pupils are ranked by their **overall percentage**, highest first. Equal percentages share a position and the next position is skipped (competition ranking). Ties are then listed by total, then name.
  - A pupil with no mark in any subject is listed last with no position. A blank subject is shown "—", and is **not** a zero.
  - The grade is the class's grade scale applied to the average.
  - In **all terms**, a subject's score is the **sum of its term totals** (three terms of 100 give a score out of 300), and the average is worked from those sums.
- **Who is listed:** the pupils enrolled in the arm in that session (still active in the current session; promoted, repeated and alumni too in a closed one), and anyone with a visible mark in it.
- **Columns:** the class's subjects in the report card's order, then any other subject with a visible mark in the arm.
- **Print and PDF:** "Print broadsheet" (A4 landscape) and "Download PDF" (pages of 16 rows, then 20).
- Shown with the Arabic names where the class, arm, session and pupils have them.

### 3. Settings

The three new switches are on **Settings > Staff permissions** (the third is [0164](0164-report-card-history-and-pdf.md)). All are **on by default**, so they are on in every branch from the release; an administrator turns them off per branch.

## Requests

- `GET /api/v1/academics/broadsheet/options?branchId=` the sessions, terms and arms this person may open.
- `GET /api/v1/academics/broadsheet?branchId=&sessionId=&periodId=&classArmId=&includeUnpublished=` (`periodId=ALL` for all terms).
- `PUT /api/v1/students/[id]/report-remarks` now also takes a class teacher (the teacher's remark only).
- The options of mark entry also list the arms a class teacher may write remarks for, view the broadsheet of, and bulk-download cards of.

## Tests added by the maintainer

`tests/unit/broadsheet-rules.spec.ts` (ranking, zero against missing, all terms, labels, paging, remark length), `tests/api/broadsheet.spec.ts`, the class-teacher remark case in `tests/api/report-card.spec.ts`, and two browser cases in `tests/e2e/results-screens.spec.ts`.

## Known limits

- The broadsheet's subject columns come from the **class's** subjects, so with class categories ([0162](0162-class-categories.md)) it must be changed to read each arm's own.
- An existing remark longer than 120 characters still shows, but can't be saved again until it is shortened (from reading the code; not tried).
- The broadsheet is drawn as an image for the PDF, so its text can't be selected.

## Verification

See the run recorded in [0165](0165-report-card-paper-layout.md) (one run covers 0163 to 0165).
