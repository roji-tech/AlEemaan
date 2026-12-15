# 0190: Import guardians and their children from Excel or CSV

Requested by the maintainer, 2026-12-15: "is it possible to use excel or csv to load in?"

## What exists already

- Users > Students > Import (CSV or Excel) takes **one guardian per pupil** (name, phone, email); brothers and sisters in one file with the same guardian share one record (task 0113 D9). It cannot give a pupil a second guardian, and it cannot attach a guardian to pupils who are already registered.

## Change

A guardians import on the same engine as staff, pupils and invitations (task 0084): file or grid, checked in the browser, dry run on the server, then saved. A button "Import" on Users > Guardians, with the branch chosen first.

- **One row is one guardian and one child**: guardian name, phone, email, the child's admission number, relationship (Mother, Father, Guardian, or any other word, which is kept as Other with that word), main contact (yes or no).
- Rows with the same guardian (the same phone or e-mail and name) in one file are **one guardian** with several children. A guardian already known in the caller's reach is **reused**, not made twice, exactly as the single form does.
- A child is found by admission number **in the chosen branch**. For children in another branch, import again with that branch chosen: the same phone and name reuses the same guardian. The dialog says so.
- Needs a name, and a phone or an e-mail. A child already linked to that guardian is noted, not an error. An unknown or archived admission number is an error on its row. The rules are those of the single form (`linkGuardian`), so there is one set.
- Same limits as the other imports: 1,000 rows, the grid 50, CSV or .xlsx.
- Authority: an administrator of that branch; every row is checked again on the server. Audited like the single form.
- A template file can be downloaded from the dialog.

## Depends on

Task 0189 (the relationship text), so "Uncle" in a file is kept.

## Not this task

Unlinking or blocking from a file. A file that names pupils by name only (admission number is what is unique).

## Tests

Unit: the columns and row rules (each has a passing and a failing example). API: the dry run and the save; a guardian shared by two rows is one record; a guardian already known is reused; an unknown admission number and another branch's pupil are refused; another branch's administrator is refused; nothing is saved when a row is wrong. Browser, desktop and phone: a file with two guardians and three children.

## Built (2026-12-15)

`lib/bulk/guardians.ts` (columns, row rules, `relationshipOf`), `lib/bulk/guardians-server.ts` (check and save), `POST /api/v1/guardians/import`, and "Add many" on Users > Guardians (branch chosen in the dialog). The save is `findOrCreateGuardian` then `linkGuardian`, the same calls as the single forms. A pupil already linked to the guardian is left as it is unless the row says a relationship or the main contact. Rows go in batches of 20 as the other imports do, so a guardian on rows in two batches is still one record.

Tests: unit (the rules, every column refusable, the relationship words, repeats), API (7: who may, dry run, one guardian on two rows, reuse and a second run, wrong rows save nothing, two branches in turn, phone or e-mail needed), browser on desktop and phone (a file reviewed, a wrong admission number fixed in the grid, saved; 320px and accessibility).
