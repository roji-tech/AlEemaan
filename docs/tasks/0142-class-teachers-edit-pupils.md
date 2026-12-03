# 0142: Class teachers correct their own pupils' details

- **Period / Focus:** 2026-12-03 (requested by the maintainer)
- **Status:** Completed
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/people-pages` -> `dev`

## 1. What was asked

"I want class teachers to be able to edit the names and information of their students based on the superadmin or admin settings. And it should be on by default."

## 2. Design

**Setting** `classTeacher.editPupils`, per branch, **on by default**, beside the other staff access switches (Settings, and Academics > Staff). No migration: it is a `SettingValue` row like the others.

**Who may use it:** an administrator of the branch (any pupil of it), or the class teacher of the arm the pupil is placed in now (active enrolment, active session), while the switch is on. A pupil who is archived or a draft is the office's.

**What they may change:** first, middle and last name, Arabic name, gender, date of birth, day or boarding.
**What stays with administrators:** admission number, class, guardians, standing, archiving. Guardians because a branch may let a parent sign in with their phone number or e-mail: whoever can change it can sign in as them.

**API:** `PATCH /api/v1/students/[id]/details`. A strict body: any other field is refused, so the route cannot widen by accident. A pupil the caller may not read is "not found"; one they may read but not edit is 403. A namesake is a 409 that can be confirmed (`allowDuplicate`); a class teacher is not told the other pupil's admission number. The audit row says `via: CLASS_TEACHER` and which fields changed, never their values.

**Screens:** "Edit details" on the pupil's file opens a form (`?edit=1` opens it from a link). The Students page and the class page say that a class teacher can correct details.

### The edit window (asked for by the maintainer, 2026-12-03)

The Students list and grid show **Edit** on the pupils a class teacher may correct (the list API marks them `canEditDetails`; the details route still decides when it is used). It opens a window without leaving the list, and the pupil's file opens the same window: who is being edited with their photograph at the top, the name and the facts grouped, gender and day or boarding as one-tap buttons, a count of changes, and Save kept in view. Closing with changes asks first.

## 3. Verification

- [x] tsc, eslint, prettier, build, unit tests
- [x] API: who may and may not, refused fields, switch off, namesake
- [x] browser: a class teacher corrects a name; the switch turned off

Run 2026-12-03 and released to production the same day (#396, #397, #398): unit and area API specs 2028 passed; browser specs for the screens touched, desktop and phone, passed after the "not found" fix (1716 passed in the re-run). The full browser suite was not run.

Run 2026-12-03 on the release candidate: unit, the related API specs and the browser specs for these screens passed (details in the release pull request). The whole browser suite was not run.
