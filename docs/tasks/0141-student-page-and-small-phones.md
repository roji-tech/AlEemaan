# 0141: A pupil's file page; the bottom bar on small phones

- **Period / Focus:** 2026-12-03 (reported by the maintainer with screenshots)
- **Status:** Completed
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/narrow-phones` -> `dev`

## 1. What was reported

1. "Fix the single student page": `/students/[id]` did not exist. The Student Lookup tool's "Open Full Student File" led to "not found".
2. On small iPhones the bottom bar's last button, More, was off the screen.

## 2. Design

**`/students/[id]`**, a read-only server page: details, guardians, attendance (figures and the latest ten days), class history; links to the report card, the class page (for its teachers) and,
for administrators, the pupil in the Students list. Access is the existing rule for reading a pupil (`getStudent` with `pupilRestriction`): anyone else gets "not found". An administrator
sees the linked guardians; other staff see only the main contact the Students list already shows them. The Students list, a class page and the lookup tool link to it; the tools window
closes when the page changes. No new API route, no database change.

**Bottom bar:** buttons take the room their word needs and may shrink; 11 px labels below 400 px.

## 3. Verification

- [x] tsc, eslint, prettier, build, unit tests (GitHub checks on #393)
- [x] browser, desktop and phone: the file page (class teacher, administrator, a pupil that is not theirs), the bar from 320 px, the class teacher tools and Students screens; a sweep of the main pages at 320 px found nothing else sticking out
