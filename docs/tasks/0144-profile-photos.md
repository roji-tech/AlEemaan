# 0144: Optional photographs of pupils, staff and guardians

- **Period / Focus:** 2026-12-03 (requested by the maintainer)
- **Status:** Completed
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/profile-photos` -> `dev`

## 1. What was asked

"I want to be able to upload profile image for both staff, guardian and students which are gonna be optional", with a well-designed flow.

## 2. Design

**Data:** one new table, `ProfilePhoto` (exactly one of a pupil, a staff record or a guardian; a check constraint). ONE additive migration, `20261204090000_profile_photos`. The files are in the image store the question bank already uses (`IMAGE_STORE`); no public address; every read goes through our route.

**Processing:** JPEG, PNG or WebP by content; refused unread above 4 MB or 40 megapixels (the host refuses bodies over 4.5 MB); drawn again as a 512 px square JPEG and a 128 px copy for lists, with no metadata (phones write the location into pictures).

**Who may see / change:**

| Person | See | Change |
|---|---|---|
| Pupil | whoever may read the pupil; the family portal for its own children | the branch's administrators; the class teacher while task 0142's switch is on |
| Staff record | staff of the record's branch | its administrators (superadmin for a record in no branch); the person themself |
| Guardian | administrators in reach | whoever may change the guardian's details |

Anyone who may not see the person gets "not found". Every set and removal is audited.

**Screens:** a cropper (choose, take with the phone's camera, or drop; drag and zoom, also by keyboard) used by "Add photo" / "Change photo" on the pupil and staff files, the Account page, the edit forms and the guardian window; an optional photo on the new-pupil and new-staff forms, sent after the record exists (a failed upload never loses the record). Shown in the three lists, the class page, the lookup tool, the staff window, the shell (own photo), the A4 profile and the portal's overview. Initials where there is none.

**Safety on release:** the table is only read by code that tolerates its absence, so a deployment that runs before the migration shows no photos instead of failing.

**Also fixed:** question bank pictures could not be saved to the Cloudinary store (their key had no extension, which that store requires).

## 3. Verification

- [x] tsc, eslint, prettier, build, unit tests (crop, processing, keys)
- [x] API: who may see and change each kind, replacement, removal, hostile files, the portal
- [x] browser: add, change and remove with a real file; phone width; accessibility scan

Run 2026-12-03 on the release candidate: unit, the related API specs and the browser specs for these screens passed (details in the release pull request). The whole browser suite was not run.
