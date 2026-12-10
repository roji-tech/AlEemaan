# Task 0168: Results > Review: search, status filter, grouping (requested 2026-12-05)

The review queue was one long list of class-and-subject cards.

## What it does

- A **Search** box (class or subject, any order, ignoring case), a **Status** filter (only groups that have results in that status) and **Group by**: **class then its subjects**, or **subject then its classes** (task 0175: the third choice is Submission Order, the flat list, and Review opens on class).
- Each group is a fold (native `<details>`, open by default) whose line says how many subjects or classes it holds and the sum of each status.
- "N of M groups match" is read out politely; an empty match says so and how to clear it. The actions on each card (approve, send back, unlock, view scores, view history) are unchanged and still work from inside a group.
- Names are sorted naturally ("JSS 2" before "JSS 10").

## Decisions

- Pure helper `src/components/results/review-view.ts`, unit tested; the panel only draws.
- Filters are kept in the page (not remembered between visits), so a reviewer never opens Review to a queue that looks empty because of an old filter.
- No migration, no API change.

## Tests

`tests/unit/review-view.spec.ts`; the existing results screens browser test still passes.
