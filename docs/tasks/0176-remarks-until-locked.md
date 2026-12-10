# Task 0176: Remarks can be written after publishing; only a lock closes them (requested 2026-12-10)

Remarks froze the moment any of a pupil's results for the term was Published, so an administrator who had published a class could no longer type a remark and had to unlock whole subjects (every pupil in them, and each unlock clears the results' verification links) just to write one.

## What it does

- A pupil's remarks (teacher's and principal's) are editable while the results are Published. They close when **any** of the pupil's results for the term is **Locked**; **Unlock** (Review) reopens them. Nothing else about who may write them changes (an administrator writes both; a class teacher the teacher's remark while the branch allows it).
- The remarks box says, on a locked card: "This student's results are locked, so the remarks can no longer change. An administrator can unlock them in Review."
- Every save is still audited (`REPORT_REMARKS_SAVED`, who and when, in the card's history).

## Decisions

- The rule moves from "Published or Locked" to "Locked" in one place on the server (`saveRemarks`); the panel only reflects it (`CardsPanel`).
- Remarks are not part of a result's content hash or verification link, so changing one after publishing does not invalidate a printed card's QR code.
- A card that parents already see changes when a remark is edited after publishing; the history shows who and when. Locking is the way to say "this term is closed".
- **Not changed:** the pupil's trait ratings and attendance still close when the results are published (their own rule, task 0150 and earlier). Say so if they should follow the remarks.
- No migration, no new route.

## Verification

- [x] API (`tests/api/report-card.spec.ts`): publish, then a save succeeds and is audited; lock, then a save is 409 and writes nothing; unlock, then a save succeeds.
- [x] browser (desktop and phone) (`tests/e2e/results-screens.spec.ts`): on a published card the box is enabled and "Remarks saved." appears; no "can no longer change" text.
- [x] browser, locked card: the box is disabled with the locked sentence (in the Lock all test of task 0177).

Run 2026-12-10: report card API 7 passed; results screens passed on desktop and phone.
