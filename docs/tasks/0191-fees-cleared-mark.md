# 0191: Mark pupils as cleared for fees, and show it at results and PIN handout

- **Period / Focus:** 2026-12-15 (Finance: clearance mark; Results and access slips: where it shows)
- **Status:** In dev (tests below); master and prod wait for the maintainer
- **Priority:** High
- **Assignee:** Claude
- **Target Branch / PR:** `claude/fee-clearance` / into `dev` only until the maintainer approves master and prod

## 1. Objective
The school can mark a pupil as **cleared** for a term (school fees and any other fees), and everyone who generates results or hands out parent PINs can see who is cleared, filter to them, and pick only them.

## 2. Decisions (maintainer's words: "mark students that have been cleared ... so we can identify them during result generation and parent PIN handout")
- **Identify, not block.** The mark is shown and can be filtered on. Nothing is withheld: a pupil who is not cleared still gets a report card and a PIN unless the maintainer asks for a withhold setting later (it is a bigger decision: a wrong mark would lock a family out).
- **A person marks it, per pupil per term.** Not derived. Other fees (books, uniform) are not always invoiced, so an invoice cannot say "cleared" alone. The Finance screen shows each pupil's invoice (paid in full / part paid / unpaid / none) as a hint and has "Select fully paid" so a bulk mark is one click, but a person confirms.
- **Who:** administrators of the branch (and superadmins through their branch grant), the same people who run finance. Teachers and the family portal never see it. The report-card roster is open to class teachers, so the flag is added to it for administrators only.
- **Audited:** every mark and unmark, with who and (optional) a note, in the audit log.
- **Term:** the term chosen on the Clearance tab (default: the current term). The mark belongs to that term only; a new term starts with nobody cleared.

## 3. Design
- **Table** `FeeClearance` (additive migration `20261215120000_fee_clearance`): `id, branchId, studentId, periodId, clearedByUserId, note?, createdAt`; unique `(studentId, periodId)`; composite foreign keys to the pupil and the term of the SAME branch (cascade). Presence of the row = cleared; undo deletes it.
- **Service** `src/lib/finance/clearance.ts`: `clearanceList` (pupils of a branch for a term with class, cleared flag, invoice hint), `setCleared` (up to 200 pupils, checks every pupil is a live pupil of that branch and the term is that branch's, one transaction, one audit entry), `clearedIds` (used by the roster and the slips).
- **Routes** `GET/PUT /api/v1/finance/clearance` (`withBranch` as "administer"; PUT rate limited).
- **Screens:** Finance gets a **Clearance** tab (class filter, search, select, "Mark cleared" / "Remove mark", "Select fully paid"). Report cards: the class roster shows a badge and the bulk dialog gets "Select cleared". Access slips: the class dialog says how many are cleared and offers "Only pupils cleared this term"; the slips on screen carry the mark (never printed: a parent's slip must not say "not cleared").
- **Responsive:** checked at 360 and 320 px; axe.

## 4. Work Breakdown
- [x] Schema + migration
- [x] Service + routes + unit/API tests
- [x] Finance Clearance tab
- [x] Roster flag + report-card badge and "Select cleared"
- [x] Access slips: counts, "only cleared", on-screen mark
- [x] e2e (desktop, mobile, 320 px, axe), docs, trackers

## 5. Open for the maintainer (not blocking)
- A withhold setting ("no report card / PIN until cleared") if wanted.
- Prod needs ONE additive migration, run by the maintainer.

## 6. Built
- **Schema:** `FeeClearance` + migration `20261215120000_fee_clearance` (additive, new table only; generated with `prisma migrate diff`). Run it on production BEFORE the code goes there.
- **Server:** `src/lib/finance/clearance.ts` (`clearanceList`, `setCleared`, `clearedIds`); `GET/PUT /api/v1/finance/clearance` (administrators; a branch in the address that is not theirs is a 404, in the body a 403; PUT limited to 60 a 5 minutes, at most 200 pupils a call; a foreign pupil or term refuses the whole request); `armRoster` adds `cleared` for an administrator only; `GET/POST /api/v1/students/access-codes` answer how many are cleared and take `clearedOnly` (the number the screen showed must match, else 409).
- **Screens:** Finance > Clearance (term, class, search, select, "Select fully paid", Mark cleared, Remove mark); report cards (count and badge for the chosen pupil; "Select cleared" in the class PDF dialog); the class access-slip dialog ("Pupils": every pupil, or only those cleared; the on-screen slip says "Fees cleared / not cleared", the printed sheet never does). The top-bar search finds the new tab.
- **Not done on purpose:** nothing is withheld; the single-pupil access-code dialog and the broadsheet do not show the mark yet (say so if you want them).
- **Tests:** `tests/api/fee-clearance.spec.ts` (7), `tests/e2e/fee-clearance.spec.ts` (2; desktop and phone, 320 px, axe).
