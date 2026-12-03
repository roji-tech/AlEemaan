# TASK-0147: Find and filter pupils on the mark sheet

- **Requested:** 2026-12-03, by the maintainer, with a screenshot of Results > Enter marks.
- **Status:** In Progress

## What

Above the mark sheet: "Find a pupil" (name or admission number, words in any order) and "Show" (all, not entered, draft, submitted, approved or published, each with its count). "Showing 3 of 19 pupils" with "Show all".

## Decisions

- **View only.** Hidden rows keep what was typed, and Save and Submit act on the whole sheet as before.
- The status filter goes by the **saved** result, so a row never disappears while it is being typed in.
- A row with a problem that the search hides is still named under the table, with how to see it.
- Changing the class or subject clears both.

## Verification

- [ ] tsc, eslint, prettier, build, unit tests
- [ ] browser: search, filter, typed marks kept
