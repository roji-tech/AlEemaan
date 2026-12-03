# 0145: Print a pupil's profile on A4

- **Period / Focus:** 2026-12-03 (requested by the maintainer)
- **Status:** Completed
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/people-pages` -> `dev`

## 1. What was asked

"We also wanna be able to print profile of a student in A4."

## 2. Design

`/students/[id]/print`, opened by "Print profile" on the pupil's file: one A4 portrait sheet shown as it will print, with a "Print or save as PDF" button (the browser's own dialog; no new library). On the sheet: the school's logo, name and contact as the branch shows them, the pupil's names and numbers, a 35 x 45 mm photograph box, personal details, guardians, attendance figures, class history, two signature lines, who printed it and when. White paper in both themes; the app around it is not printed.

**Access and content are the file page's** (`pupilFile`, one function for both), so the printout can never show more than the screen: an administrator gets the guardians, other staff the main contact. No new API route, no database change.

## 3. Verification

- [x] tsc, eslint, prettier, build, unit tests
- [x] browser: the sheet, print media, one PDF page, accessibility scan, phone width

Run 2026-12-03 and released to production the same day (#396, #397, #398): unit and area API specs 2028 passed; browser specs for the screens touched, desktop and phone, passed after the "not found" fix (1716 passed in the re-run). The full browser suite was not run.
