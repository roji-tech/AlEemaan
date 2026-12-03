# TASK-0149: Class teachers add pupils to their own class

- **Requested:** 2026-12-03, by the maintainer.
- **Status:** In `dev` (#406, 2026-12-03). Not yet on `master` or `prod`.
- **Release:** 1 (no database change)

## What was asked

"I want class teachers to be able to add new students to their class based on the superadmin/branch admin settings, which will be ON by default for now."

## Design

**Setting** `classTeacher.addPupils` ("Class teachers add new pupils to their class"), per branch, **on by default**, with the other staff access switches. A `SettingValue` row; no migration.

**Who:** the class teacher of the arm, while the switch is on, and administrators. A teaching-staff sign-in is needed, as for adding subjects.

**What a class teacher gives:** first, middle and last name, Arabic name, gender, date of birth, day or boarding, and a photo (only while they may also correct details, which the photo rule follows).

**What stays with administrators** (the same line as for editing, task 0142):
- **Admission number:** always generated.
- **Class:** always the teacher's own arm, taken from the address, never from the request body.
- **Guardians:** a guardian's phone or e-mail can be what signs a parent in.
- **Drafts, fee settings, standing.**

**API:** `POST /api/v1/academics/arms/[id]/pupils`. A strict body: any other field is refused. An arm of another branch is "not found". Refused (409) when the branch has no active session, so a pupil is never created outside the teacher's class. A namesake is a 409 that can be confirmed (`allowDuplicate`) without telling the teacher the other pupil's admission number. The audit row says `via: CLASS_TEACHER` and the arm. At most 40 in five minutes for each teacher.

**Screens:** "Add pupil" on the class page and on the Students page.

**Telling administrators** is TASK-0153 (release 2, it needs a table).

## Verification

- [x] API: allowed; switch off; another arm; another branch; subject teacher; refused fields; namesake; no active session
- [x] Browser: a class teacher adds a pupil, who appears in the class
- [x] `tsc`, lint, format, build
