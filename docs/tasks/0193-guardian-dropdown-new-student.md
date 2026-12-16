# Task 0193: the guardian dropdown on the New student form

Requested 2026-12-16. Follows [task 0192](0192-guardian-dropdown.md). Status: built, in dev.

## Design

- New pupil only: "Choose an existing guardian" (name and phone) in "Main guardian" and in each "Add another guardian" row.
- Main guardian: choosing one fills the form's existing "chosen guardian" state (`guardianId` is sent). "Not this guardian" goes back to typing.
- Extra rows: a row can hold a chosen guardian instead of typed fields; it is linked with `POST /api/v1/students/[id]/guardians { guardianId }`.
- A guardian chosen in one place is not offered in the others.
- "Find an existing guardian" (by typed phone or e-mail) stays. No server change, no migration. The edit form is unchanged.
