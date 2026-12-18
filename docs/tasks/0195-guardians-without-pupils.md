# Task 0195: guardians added from a file before they have a pupil, and a warning for those not yet connected

Requested 2026-12-18 ("add multiple guardians at once by file uploading, then we start connecting them to students afterwards; the system also displays a warning about the number of guardians yet to be connected to any student"). Status: built, in a pull request to dev (2026-12-18); the migration is the maintainer's to run on production. Follows [task 0194](0194-class-teacher-guardian-suggestions.md).

Builds on [task 0190](0190-import-guardians-from-a-file.md) (Users > Guardians > "Add many": one row is one guardian and one pupil, by admission number).

## The problem to solve first

A branch administrator sees only guardians who have at least one child in a branch they administer (`guardianInScope`), and may edit or make a code only for a guardian whose children are all in their
branches (`mayActForGuardian`). A guardian with **no** child belongs to nobody, so a branch administrator who just imported one could not see, find or connect them. Guardians with no pupil therefore
need a branch of their own.

## Decisions

1. **A row may have no pupil.** In "Add many" the admission-number column becomes optional. A row with one makes the guardian and connects the pupil, as today; a row without one makes the guardian only
   ("not connected yet"). The branch chosen in the dialog is where such a guardian is registered. A relationship or a main-contact answer on a row with no pupil is a problem on that row (they
   belong to a pupil). The same guardian twice with no pupil is a repeat; the same guardian on one row with a pupil and another without is fine. Still all rows or none, audited as before.
2. **Where a guardian with no pupil belongs.** One new nullable column, `Guardian.registeredBranchId` (foreign key to the branch, set to null if the branch goes), set when the import makes a guardian
   with no pupil, and when the last pupil is unlinked from a guardian who has none recorded (so they do not vanish from view). It is only used while the guardian has no child:
   - seen by a superadmin, and by an administrator of `registeredBranchId`; once a child is linked the usual rule (children's branches) applies again;
   - edited by the same people (`mayActForGuardian` takes the registered branch into account when there are no children);
   - **no access code until a pupil is connected**: a code opens children, and there are none (the dialog says so; the route answers 409).
3. **Reuse, not duplicates.** Importing the same file again, or a file that later carries admission numbers, finds the guardian already made (same phone or e-mail and name, within reach) and connects the
   pupil to them: the unconnected guardian is in reach of the branch that registered them.
4. **Connecting afterwards** uses what exists: open the guardian, "Add pupils" (several at once, with relationships, from any branch the administrator runs), or import again with admission numbers.
   The filter "Not connected to a pupil" lists only those, so the work is a short list that shrinks.
5. **The warning.** The number of guardians in the administrator's reach with no pupil (not archived) is shown
   - at the top of Users > Guardians as a notice: "12 guardians are not connected to any pupil yet" with a button that applies the filter; gone when the number is 0;
   - on the Guardians tab label of Users as a count, so it is seen before the tab is opened;
   - on each such guardian's card as a chip "No pupil yet".
   The count follows the person's reach: a branch administrator counts their branches' registered guardians, a superadmin counts every guardian with no pupil (including older ones with no branch).
6. **Nothing else changes.** Pupils' own guardian columns, the family sign-in, and class teachers' suggestions (task 0194) are untouched: a teacher's search still finds only guardians who already have a child in their branch.

## Data (one additive migration, `20261218090000_guardian_registered_branch`)

`Guardian.registeredBranchId TEXT NULL` with a foreign key to `Branch(id)` `ON DELETE SET NULL` and an index. Nothing existing changes; every existing guardian has null. **The maintainer runs it on production
before the code is deployed there** (together with task 0194's, if that is not yet applied: the Migrate production workflow applies every pending one; `-f source=master`).

## Routes

- `POST /api/v1/guardians/import` the same route; `admissionNo` may be empty.
- `GET /api/v1/guardians?status=unconnected` the filter; the list's answer carries `unconnected` (the count, whatever the filter) beside the page.
- `GET/PATCH /api/v1/guardians/[id]`, `POST /api/v1/guardians/[id]/children`, the photo and access-code routes keep their rules, now with the registered branch counted for a guardian with no child.

## Tests

API: a file of guardians with no pupil makes them (audited), visible to the importing branch's administrator and a superadmin but not another branch's (404); the count and the filter; reuse on a second
import and when a later file names a pupil; mixed rows; a relationship with no pupil is a problem and nothing is saved; connecting a pupil makes the count fall; an unconnected guardian's details can be
corrected by the branch administrator and a code is refused until a pupil is connected; unlinking the last pupil keeps the guardian visible to that branch. Unit: the row rules and the authority rule.
Browser: upload a small CSV of guardians, see the notice and the count, filter, connect a pupil, the notice shrinks; desktop and phone, axe, 320px.

## Not in this version

Deleting or archiving a guardian who will never have a pupil (they can stay on the list or be given a pupil); a notice on the Overview page; backfilling a branch onto guardians who lost their last pupil
before this task.

## As built (differences and details worth knowing)

- **The scope filter is now one `AND` entry** (`guardianInScope`): a branch administrator sees guardians with a child in their branches OR with no child that their branch registered. It sits in an `AND` list on purpose,
  because spreading two `where` objects keeps only the last `OR`, which would have let a search replace the scope. `listGuardians` builds a single `AND` list; the API spec has a test that a search and each filter
  never widen another branch's administrator's reach.
- **A code was already refused** for a guardian with no pupil (409 `NO_CURRENT_TERM`: "Link a pupil to this guardian first"); the detail now also says `can.code: false` and the dialog says why.
- **"No code for this term" leaves them out** (a guardian with no pupil cannot have a code); they are listed under their own filter, "Not connected to a pupil", in the same Access list.
- **The warning**: a notice at the top of Users > Guardians ("3 guardians are not connected to any pupil yet.", with "Show them"), the count on the tab ("Guardians (3 to connect)"), and a "No pupil yet" chip on each card
  (with the branch that registered them). The count comes from the list answer (`unconnected`, whatever the filter and search) and from the page on first load, so it renews as pupils are connected. `pagedOk` takes an
  optional `extra` for facts beside the rows, and `usePagedList` returns it as `extra`.
- **Last pupil unlinked** (`unlinkGuardian`): sets `registeredBranchId` to that pupil's branch when the guardian has none, so they stay visible to that branch.
- **Import wording**: the dialog's noun is now "guardian row(s)" ("3 guardian rows added."), since a row with no pupil is not a link. The repeat message reads "This guardian with this pupil (or with no pupil) is already
  on row N." The admission number column is optional, so a file with only Guardian and Phone can be read.
- **Teachers' search (task 0194) is unchanged**: it still lists only guardians with a child in the teacher's branch, so a guardian with no pupil never appears to a teacher.
