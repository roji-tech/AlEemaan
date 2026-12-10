# Task 0175: Results > Review: three ways to list the queue, grouped by class by default (requested 2026-12-10)

The "Group by" box offered No grouping, Class then subjects, and Subject then classes, and opened on No grouping.

## What it does

- The box now offers **Class, then subjects**, **Submission Order** and **Subject, then classes**, and Review **opens on Class, then subjects**.
- **Submission Order** replaces "No grouping": the flat list, with the group that was submitted first at the top (it has waited longest). A group's time is the earliest of the submission times shown on its card; a group with nothing submitted yet (only drafts) is last; ties keep natural class, then subject, order.
- The two grouped views are unchanged (each group folds, counts are summed, names sort naturally).

## Decisions

- "Submission Order" is oldest first, not newest first: a reviewer works down a queue, and the thing that has waited longest should be at the top. One line to turn it round in `orderBySubmission` if the school prefers newest first.
- The queue already carries who submitted and when (task 0161), so there is no new query, no API change and no migration.
- Pure helper `orderBySubmission` in `src/components/results/review-view.ts`, unit tested; the panel only draws.

## Verification

- [x] unit: `tests/unit/review-view.spec.ts` (submission order: earliest first, drafts-only last, ties natural, input not reordered).
- [x] browser (desktop and phone): `tests/e2e/results-screens.spec.ts` (opens on class; the three options in this order; Submission Order gives the flat list; the card actions still work).

Run 2026-12-10: unit lane 1769 passed; results screens passed on desktop and phone.
