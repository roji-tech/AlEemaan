# 0197: Phone layouts, the offline page, safer sign-in and an activity log

- **Period / Focus:** 2027-01-01 (faults found in a review of the product)
- **Status:** Built and tested; in a pull request into `dev`
- **Priority:** High
- **Assignee:** Claude (requested by the maintainer: "fix our problems first, then plan the missing features")
- **Target Branch / PR:** `claude/comparison-fixes` into `dev`
- **Started:** 2027-01-01 22:50:00 UTC
- **Ended:** 2027-01-02 05:05:00 UTC
- **Duration:** about 6 h 15 min, most of it test runs

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

The faults found in the review are fixed, each with a test that fails on the old code, and nothing that works today stops working.

## 2. Context

- The offline page (ISS-0025) and a dashboard that grew wider than a phone (ISS-0026) were repaired on the branch of task 0196, which was merged into `dev` (#506) while this task was being tested. This branch sits on top of it, so neither fix is part of this change. The remaining phone faults are ISS-0029.
- `CLAUDE.md` rules 1, 6, 8 and 9; `docs/HANDOVER.md` section 7.

## 3. Design

### A. Offline page (ISS-0025)
Shipped with task 0196 (#506): the address that does not exist left the service worker's list, and the page stopped promising tools it does not have.

### B. Phones (390 px)
| Fault | Design |
| --- | --- |
| Dashboard can grow wider than the screen | Card grids get `grid-cols-1` (shipped with task 0196). |
| Portal term picker pushes the page sideways | Label above the picker on a phone; the picker takes the width there is. |
| Portal sections hidden off screen with no sign | Use the shared `Tabs` strip (fades at the edge that has more, keeps the chosen tab in view, arrow keys), as the staff screens do. |
| Report card columns cut off with no sign | A `ScrollRegion` says "swipe sideways" when, and only when, the table is wider than its box. Never printed. On the template card, which is white in both themes, the sentence has a fixed dark colour. |
| Mark entry is a 640 px table to swipe | Under 640 px each pupil is a card (name and status, the marks, total and grade). One set of inputs: the same table restyled, with the table roles stated. |

An "absent" mark is a change to what is stored, not a layout fix: it is in the feature plan (task 0198), not here.

### C. Sign-in
1. **Family sign-in takes an access code unless the branch chooses otherwise.** `Branch.legacyPortalSecrets` defaults to `false`. This replaces the starting value chosen in task 0094 D7 ("on until the branch's codes are out"); the switch itself stays, on Settings > Sign-in access (a branch administrator: Users).
   - A branch where family sign-in is **closed** is set to `false` by the migration: nobody can be relying on the old way there.
   - A branch already **open** to families keeps what it has: the migration locks nobody out.
2. The portal's code box hides what is typed, with a Show button (it is a reusable secret).
3. `Permissions-Policy` turns off camera, microphone and location, which no screen uses.
4. **A school-wide switch "Administrators must use two-step verification"**, off until a superadmin turns it on.
   - Only a superadmin who has two-step verification on their own account can turn it on, with a fresh proof; turning it off needs a fresh proof too. Audited.
   - While on, an administrator (superadmin or `ADMIN` anywhere) without it can reach the Account page and the `/api/v1/auth/` and `/api/v1/account/` routes, and nothing else, until it is set up. Nobody is signed out.
   - Without `MFA_ENCRYPTION_KEY` two-step verification does not exist, so the switch cannot be turned on and has no effect.
   - Off by default because it changes what other people must do before they can work; they should be told first.

### D. Activity log (`/activity`)
- Reads the existing `AuditLog`; writes nothing; no migration.
- **Superadmins only.** A row carries no branch, and working one out for every kind of target is where a leak would come from. A branch view can be added later with a branch column.
- Newest first, cursor paged, filtered by kind of action, by person (name or e-mail) and by date.
- A value whose key looks like a secret (`password`, `secret`, `token`, `hash`, `otp`, `recovery`) is shown as "hidden". No writer stores one today; this keeps a future one off the screen.
- Question-bank and mark history keep their own screens and are not repeated here.

## 4. Work breakdown

- [x] A. Offline page and its tests (shipped with task 0196)
- [x] B. Dashboard (task 0196), portal picker, portal sections, report card hint, mark-entry cards
- [x] C. Family sign-in default (migration), code box, Permissions-Policy, administrator two-step switch
- [x] D. Activity log API, screen, navigation, search
- [x] Docs: catalogs, `docs/issues`, `current-tasks.md`

## 5. Verification

- [x] New tests seen to fail on the old code
- [x] typecheck, lint, Prettier on changed files, build, `tasks:check`
- [x] unit, integration, API and HTTPS projects
- [x] browser tests, desktop and phone (the whole suite)
- [x] axe in both themes on the new screen and the changed ones

Run on this branch on top of `dev` at `a6b6b284`, 2027-01-02:

| Suite | Result |
| --- | --- |
| unit, integration, API, HTTPS | 4,333 tests: 4,332 passed; the send-order test of communication batches failed once (rows written in the same millisecond had no order), was repaired and then passed 10 of 10 |
| browser, desktop and phone | 1,898 tests: 1,792 passed, 106 skipped by design, none failed |

The browser suite ran in two parallel lanes with longer waits (150 s a test, 30 s an expectation) because the machine is shared.

Found by the suite and fixed before the pull request: the swipe hint was hard to read on the white report card in the dark theme; the forms spec found two tab panels once the portal's sections became tabs.

## 6. Release notes for the maintainer

- One migration, `20270101120000_family_signin_code_only`. Staging runs it on the push to `master`. Production: run *Migrate production* (`-f source=master`) before merging into `prod`. The old code works with it and the new code works without it.
- After the release, branches already open to families still accept a date of birth or phone number. Hand out access codes, then turn that off.
- The walkthrough's portal chapter still signs in with a date of birth and an old field label. It needs family access codes (or the switch on) before its next run.
