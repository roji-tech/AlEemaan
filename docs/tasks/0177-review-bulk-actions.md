# Task 0177: Review acts on a whole class, subject or term at once: a three-dots menu and "Lock all" (requested 2026-12-10)

Every action in Results > Review was per card (one class and one subject), so publishing or locking a class of twelve subjects took twelve presses, and closing a term took one per card.

## What it does

- In the two grouped views, each **class or subject heading** has a three-dots button at its far end. Its menu offers only what has something to do under that heading, with the number of results: **Approve, Publish, Lock, Return to teacher, Send back for review, Unlock**.
- **Lock all (N)** beside "Results waiting for you" locks every published result of the chosen term, whatever the search box shows. It is not shown when nothing is published.
- Every bulk action asks for **confirmation** first: how many results, in how many sheets (a class and a subject), and what it does. Unlock asks for the **reason** (5 characters or more) that the history keeps.

## Decisions

- No new route and no new permission: the menu calls the same `POST /api/v1/academics/results/transition`, so the server still decides who may do what, from which status, and "not your own entries". Unlock is shown to administrators only.
- A job over 500 results is sent in batches of at most 500, a card's results kept together where they fit. Each batch is all or nothing; if one is refused the run stops there and says "stopped after N of M results" with the server's own sentence.
- Approve leaves out cards still waiting for the head of department's review (task 0126), and the confirmation says how many.
- A heading's menu acts on what the search and status filter currently show under it, and the confirmation says so when a filter is on. Lock all ignores the filters.
- Lock all locks **published** results only: drafts, submitted and approved results are untouched, so it cannot hide unfinished work from view. A locked card closes its results and its pupil's remarks (task 0176); Unlock reopens them.
- The menu sits outside the `<summary>` and the `<details>` (a button cannot live inside a summary, and a closed `details` hides its children).
- Rules in `src/components/results/review-bulk.ts` (pure, unit tested); the panel only draws and calls. No migration.

## Verification

- [x] unit: `tests/unit/review-bulk.spec.ts`.
- [x] browser (desktop and phone): `tests/e2e/results-screens.spec.ts`: class menu (approve, publish, cancel sends nothing), subject menu (lock one subject), Lock all, locked remarks closed, unlock with a reason, axe on the menu and the confirmation, no sideways scroll.

Run 2026-12-10: unit and results screens passed on desktop and phone.
