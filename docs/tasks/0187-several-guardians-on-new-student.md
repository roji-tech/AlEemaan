# 0187: Several guardians when a pupil is registered

Requested by the maintainer, 2026-12-14: "can we also add multiple guardians too".

## What exists already

- A pupil can have any number of guardians. They are added one at a time from the pupil's Actions > Guardians.
- The New student form takes the main guardian only, so a second parent means registering the pupil, finding them in the list and opening that dialog.

## Change

- The New student form gets "Add another guardian" under the main guardian: name, phone, email and relationship for each, with Remove. Up to four more.
- Each needs a name and a phone or email, checked before anything is saved.
- The pupil is registered first. Each extra guardian is then added through the existing `POST /api/v1/students/[id]/guardians`, which checks authority, reuses a guardian already known by that phone and name (a brother's or sister's parent is not doubled), keeps one main contact and writes the audit. No new route, no schema change.
- If one cannot be added, the pupil stays registered and the message names who was not added and why.
- Editing an existing pupil is unchanged (the Guardians dialog does it).

## Not this task

Several guardians in a spreadsheet import, and the class teacher's short "Add pupil" form (guardians are an administrator's).

## Tests

Browser (desktop and phone), with axe: a pupil registered with two more guardians, one of them already a guardian of a sibling; a half-filled row stops the save.
