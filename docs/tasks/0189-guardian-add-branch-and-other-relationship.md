# 0189: Add guardian: pick the branch, add every child at once, and say what "Other" is

Requested by the maintainer, 2026-12-15, looking at Users > Guardians > Add guardian: "how do I change the branch on this page and add multiple", "as a superadmin or a user that is an admin on two branches, can I add students from different branches to one guardian", "I should be able to type in a relationship if I choose Other".

## What exists already

- The pupil search of this dialog is **not tied to one branch**: it searches every branch the caller administers (a superadmin: all), and every result shows its class and branch. Each pupil is checked again against the caller's reach when the guardian is saved. So a superadmin, or an administrator of two branches, **can already** link pupils of different branches to one guardian, and a guardian is one person across branches. Nothing on the screen says so, and there is no branch control, which is why it looks as if there were only one.
- Several pupils: each "Add" puts a pupil in the Chosen list, up to 20.
- "Other" is stored as the word OTHER and nothing more.

## Changes

1. **Branch filter** in "Find a pupil", shown when the caller administers more than one branch: "All my branches" (the default) or one branch. A line says that pupils of different branches can be added to the same guardian. The server checks the chosen branch against the caller's reach (a branch that is not theirs finds nothing).
2. **Add all shown**: one button adds every pupil in the result list that is not already chosen or linked, up to the 20.
3. **Other, in words.** Choosing "Other" shows a text box "What is the relationship?" (2 to 60 characters, e.g. "Uncle", "Grandmother"). It is shown wherever the relationship is shown ("Other: Uncle"). It is kept only with Other and cleared when the relationship changes. Everywhere a relationship is chosen: the pupil picker, a pupil's Guardians dialog, a guardian's child rows, the main guardian and the extra guardians of the New student form.

## Data

One additive migration: `StudentGuardian.relationshipNote VARCHAR(60) NULL`. The old code runs on the new schema, so the migration is applied before or with the deploy. It is the maintainer's to run on production.

## Not this task

Importing guardians from Excel or CSV: task 0190.

## Tests

Unit: the rule (a note needs Other, is trimmed, 2 to 60 characters, dropped for any other relationship). API: a note is saved with Other, dropped with any other relationship, cleared when the relationship changes, refused when too short or too long; the pupil search narrowed to a branch, and a branch outside the caller's reach finds nothing; an administrator of two branches links pupils of both to one guardian. Browser, desktop and phone: the branch filter, Add all shown, and the Other text box.

## Built (2026-12-15)

- The pupil search answers `branches` (the ones the caller administers) and takes `branchId`; with no words it answers the branches only. A one-letter search is still refused.
- `RelationshipField` (a form being filled in) and `SavedRelationship` (a saved link: Mother, Father, Guardian or none save at once; Other asks for the words and has its own Save) are used on the picker, a guardian's child rows, a pupil's Guardians dialog, the New student form's main guardian and its extra guardians. The label says "Uncle" for Other with words.
- A scrolling result list is now reachable by keyboard (found by the 320px accessibility check).
- Tests: unit (the rule, the label, the payload), API (6: words kept and cleared, too short, the pupil route and the New student form, branches and the filter, a branch not theirs, an administrator of two branches), browser on desktop and phone (the filter, Add all shown, Other in words at 320px; a saved relationship).
