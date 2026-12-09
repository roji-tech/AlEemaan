# TASK-0161: Review: see the scores, and who entered or submitted them

- **Requested:** 2026-12-05, by the maintainer, with screenshots of Results > Review: "I also need to be able to review this, clicking and seeing the scores", "it should also display who submitted it and when on that list", "can you put the branch and term side by side and then wrap if it run out of space".
- **Status:** Built and tested; not yet live
- **Release:** no database change

## What changes

1. **View scores** on each sheet (class arm and subject) in the queue: a table of every pupil who has a mark, with each assessment part, exam, total, grade and status. Read only.
2. Each sheet in the list says **who and when**: "Submitted by Name · date" for results past draft; "Marks entered by Name · last changed date" for drafts. Several people are listed separately, with the latest time for each.
3. **Branch** and **Term** sit side by side and wrap when there is no room.

2026-12-05, later: the names and times in those lines are bold (commit d05a14a8, #431).

## Decisions

- The scores are read from the **saved results**, not from today's assessment scheme. A sheet can be reviewed even when its scheme has since been changed or archived (0158), and what is shown is exactly what would be approved.
- Same people as the queue: administrators of the branch, and an approver for the arms their approval scope reaches. Anything else is "not found".
- Pupils with no mark are not listed.
- The head-of-department review panel is not changed.

## Request

`GET /api/v1/academics/results/queue/scores?branchId=&periodId=&classArmId=&subjectId=`

The queue reply gains `entered` and `submitted`: `[{ name, at }]`.

## Verification

- [x] API: who and when in the queue; the scores; administrator, approver in and out of scope, teacher, other branch
- [x] Browser, computer and phone, with axe
- [x] `tsc`, lint, format, build

Run on 2026-12-05: `tsc`, lint, build, format of the changed files, all unit tests (1733 passed), related API specs (59 passed), related browser specs on computer (19) and phone (9). The side-by-side layout was checked by a screenshot at 1280 px signed in as a superadmin. Not run: the whole API and browser suites.
