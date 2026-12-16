# Task 0192: choose an existing guardian from a dropdown (Add guardian)

Requested 2026-12-16. Status: built, in dev.

## Want

In Users > Guardians > "Add guardian", pick a guardian who is already there from a dropdown that shows their name and phone number, then add children to them, instead of typing them again.

## Design

- A "Choose an existing guardian" button above the Name field opens a panel: a search box (name, phone or e-mail) and a list of guardians, each with name and phone (e-mail when there is no phone).
- Choosing one uses the dialog's existing "existing guardian" state: their card, then "Add pupils" (`POST /api/v1/guardians/[id]/children`). "Not them" goes back to typing.
- Typing a new guardian works as before, including the match on a whole phone number or e-mail.
- Data: the existing `GET /api/v1/guardians?q=&limit=20` (administrators only, limited to the caller's branches). No new endpoint, no migration. 20 at a time; the panel says when there are more.
- Keyboard: Escape closes the panel, not the dialog. The Name field keeps the first focus.

## Not in this task

The New student form keeps its "find by phone or e-mail" button.

## Built

- `src/components/guardians/GuardianDropdown.tsx` (new), used by `AddGuardianDialog.tsx`.
- Browser test in `tests/e2e/guardians-tab.spec.ts` (desktop and phone, with axe): the list shows name and phone, Escape keeps the dialog open, search by phone digits, choose, add a pupil, no second guardian made.
- Run: the three guardian browser specs (13 passed) and the whole unit project (1818 passed). Not run: the full API and integration suite (no server code changed).
