# TASK-0150: Confirm before submitting marks; subjects with several teachers

- **Requested:** 2026-12-03, by the maintainer.
- **Status:** In `dev` (#406, 2026-12-03). Not yet on `master` or `prod`.
- **Release:** 1 (no database change)

## What was asked

1. "In the mark inputting page under result, when 'Submit for review' is clicked, I want a confirmation popup before final submission."
2. "We wanna be able to have multiple teachers teaching the same class a subject." (Several class teachers is TASK-0152.)

## What already works

A subject in an arm can have several teachers: the database, the assignment screens and the marking schemes already allow it.

## The gap found

A teacher may submit only the marks they entered (an administrator may submit any). The Submit button sent **every** draft on the sheet, so once two teachers had each entered some marks, **neither could submit**: the whole request was refused.

## Design

- **The rule is kept** (another teacher cannot submit your marks; `tests/api/results-workflow.spec.ts`). The sheet now says, for each draft, whether this person may submit it and who entered it.
- The button submits **only what this person may submit** and counts that. Drafts entered by someone else are named, with who submits them.
- **Confirmation popup** before anything is sent: class, subject and term; how many are submitted; that they cannot be changed afterwards unless sent back; how many pupils have no marks and are left out; whose drafts stay behind; and that pupils hidden by the search are included. Cancel is focused first.

## Verification

- [x] API: the sheet marks own and others' drafts; a shared sheet submits in two halves
- [x] Browser: cancel sends nothing; confirm submits
- [x] `tsc`, lint, format, build
