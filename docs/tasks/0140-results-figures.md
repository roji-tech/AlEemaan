# 0140: Figures on the Results page; folding sections on the class page

- **Period / Focus:** 2026-12-03 (the maintainer's requests, with screenshots, after 0139 went live)
- **Status:** In Progress
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/contrast-and-test-fixes` -> `dev`

## 1. What was asked

1. "Each section on this page should be collapsible" (the class page).
2. "Can we have some stats on this page about marks, entered scores and reports or whatever fits, then we have the tabs under it" (Results).
3. The assessment scheme and grading scale become two of those figures; clicking the card opens a pop-up with the details.
4. "Grading in use" is no longer an accordion under the tabs.

## 2. Design

**Class page:** Subjects, Pupils and Assessment and grading each use the existing `CollapsibleSection` (open by default, a fold remembered in the browser).

**Results page:** six cards above the tabs, for the branch chosen below and its current term.

| Card | Counts | Whose |
|---|---|---|
| Marks entered | entered of expected, with a bar | the class and subject pairs this person may enter (the same list as the dropdown) |
| Waiting for approval | submitted; how many are still draft | administrators and general approvers: the branch; a scoped approver: their classes; others: their pairs |
| Approved or published | both; how many are published | the same |
| Report cards | pupils with a published result, of the pupils | the classes whose report cards this person may read |
| Assessment scheme | the scheme and its parts, or how many are in use | `GET result-sheets/grading` (unchanged) |
| Grading scale | first to last grade, or how many are in use | the same |

The last two are buttons; each opens a dialog showing the existing grading cards, limited to the parts or to the bands.

- New read-only route `GET /api/v1/academics/result-sheets/figures?branchId=` (`withBranch` staff-read; another branch is a 404).
- The cards load again after marks are saved, submitted, reviewed or a scheme changes, and when the tab changes.
- No current term: the counts say so; the two grading cards still work.
- No database change.

**Progress bars:** an empty bar drew as a solid grey line that read as complete. One `ProgressBar` with an explicit track and fill, used here and in the marks bars.

## 3. Verification

- [ ] tsc, eslint, prettier
- [ ] unit tests (summary words)
- [ ] API tests (who sees which counts; another branch; signed out)
- [ ] browser tests on desktop and phone, with axe
