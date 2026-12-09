# Task 0169: Snapshots of each saved draft (requested 2026-12-05)

The maintainer: "we also need a way to be able to save snapshots of each saved draft, maybe save new changes?"

## What it does

- Every save of the mark-entry sheet that **changes** a result keeps a snapshot of it (each part, the exam, the total and the grade), and for a change also what it was before. A save that changes nothing keeps nothing (the sheet already skips unchanged rows).
- In Results > Review > View history, each ENTERED or EDITED event has a fold, **What this save said**: the first save lists every mark; a later save lists only what moved, as "Exam 40 → 55 of 60" and "Total 55 → 70 of 100, grade B".
- Anyone who may read the history today (administrators of the branch and approvers in scope) sees the snapshots. Nobody else can: the history route is unchanged.

## Decisions

- Stored in the general audit log (`RESULT_SNAPSHOT`, target `ResultAudit` = the audit row of the save). **No migration**, nothing to apply on the hosted databases. If the maintainer later wants a "restore this version" button, a table of its own would be cleaner and would need a migration; this keeps the data so that can follow.
- Written in the same transaction as the save, so a snapshot exists exactly when the audit row does.
- Snapshots of results saved before this change do not exist; their history shows totals only, as before.

## Tests

`tests/unit/review-view.spec.ts` (lines for a first save and for a change, JSON round-trip, bad data), `tests/api/results-workflow.spec.ts` (first save, a changed save, an unchanged save).
