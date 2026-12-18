# Task 0194: class teachers suggest guardians, an administrator approves

Requested 2026-12-17 ("let class teachers suggest guardians, with admin approval; this would be an admin settings ON/OFF"). Status: built, in dev (2026-12-18); the migration is the maintainer's to run on production before the code goes there.

Today guardians are administrator-only. A class teacher can add a pupil to their own class and correct a pupil's name and details (when the branch allows it), but those routes refuse every
guardian field. A class teacher is the person who knows the family, so they may now **suggest** a guardian; nothing is linked until an administrator approves.

## Decisions

1. **Setting.** `classTeacher.suggestGuardians` in the existing class-teacher permissions (`STAFF_PERMISSIONS`), per branch, **default OFF** (guardians' phone numbers are personal data).
   Shown in Settings and Academics > Staff beside the other class-teacher switches; every change is audited in `SettingAudit` already. No migration for the setting.
   Turning it off stops new suggestions and the guardian search. Suggestions already waiting stay decidable, and a teacher can still withdraw theirs.
2. **Who may suggest.** A class teacher (the signer or a co-teacher) of the pupils' class, in a branch where the setting is on. A subject teacher may not. An administrator does not need to:
   they add guardians directly (a superadmin who is also a class teacher is told so).
3. **Existing guardians: a restricted search, not the list.** The teacher types at least 3 letters of a **name**; the answer is at most 10 guardians who already have a child in the same
   branch, each with name and the **last 4 digits** of the phone (`••• 2222`), never the e-mail, never the children. Not searchable by phone or e-mail (that would let a teacher test whether
   a number is a guardian here). Rate limited (60 searches in the limiter's window). Only while the setting is on, only for class teachers. The suggestion stores only the guardian's id;
   the administrator sees the full details.
4. **Several pupils at once.** One suggestion is one guardian (existing, or new: name and phone and/or e-mail) with 1 to 20 pupils (`MAX_CHILDREN_AT_ONCE`), each with a relationship
   (Mother, Father, Guardian, Other and its words). Every pupil must be a live pupil currently placed in an arm the sender is class teacher of, all in one branch (the branch is read from the
   pupils, never from the request). A teacher cannot make a guardian a pupil's main contact; that stays the administrator's call. A pupil who is not theirs is the same 404 as an unknown one.
5. **Approval.** Administrators of the branch and superadmins; never the sender. The whole suggestion is approved or declined; a decline needs a reason (shown to the teacher). Approving does
   exactly what Add guardian does today, all or nothing, in one transaction: `findOrCreateGuardian` (a guardian with the same whole phone/e-mail and name is reused) then `linkChildren`.
   The status is changed first with a compare-and-set (`PENDING` to the new state), so two administrators cannot both decide it; a failure rolls the status back too. A guardian archived
   meanwhile, or a pupil archived or gone, is a 409 with the reason; the suggestion stays pending.
6. **Teacher's view.** Under the pupils on My classes: "Guardian suggestions" lists their own with status (Waiting, Approved, Declined with reason, Withdrawn) and "Withdraw" while waiting.
   They never see another teacher's suggestions.
7. **Admin's view.** A new tab "Guardian suggestions (N)" on Approvals (N = waiting in their branches), and a bell notice to the branch's administrators (no e-mail in this version). Each card:
   who suggested, the guardian (full phone and e-mail; for an existing guardian, who they are already guardian of in the branch), the pupils with class and relationship, the note.
8. **Limits.** At most 20 waiting suggestions per teacher; at most 30 sent per teacher in the limiter's window; a suggestion that repeats a waiting one (same guardian and a pupil in common) is
   refused; one whose pupils all already have that guardian is refused. Note up to 300 characters. All fields have lengths.
9. **Audit.** `GUARDIAN_SUGGESTED`, `GUARDIAN_SUGGESTION_APPROVED`, `GUARDIAN_SUGGESTION_DECLINED`, `GUARDIAN_SUGGESTION_WITHDRAWN` (targetType `GuardianSuggestion`; ids and counts, never a phone or a reason's words).
   The approval's own `GUARDIAN_CREATED` / `GUARDIAN_LINKED` rows are written as usual, by the administrator.

## Data (one additive migration, `20261217090000_guardian_suggestions`)

`GuardianSuggestion` (branch, requester, status, existing `guardianId` or a new guardian's `name`/`phone`/`email`, note, decision fields) and `GuardianSuggestionPupil` (suggestion, pupil,
relationship, relationship note). New enum `GuardianSuggestionStatus`. Nothing existing is changed. **The maintainer runs it on production before the code is deployed there.**

## Routes (all `withAuth`; branch rules as everywhere)

- `GET  /api/v1/guardian-suggestions/guardians?branchId=&q=` the restricted search (class teachers; setting on).
- `GET  /api/v1/guardian-suggestions?as=mine|review&status=waiting|decided` own suggestions, or those of the branches the caller administers.
- `POST /api/v1/guardian-suggestions` send one.
- `POST /api/v1/guardian-suggestions/[id]/decision { decision: "approve" | "decline", reason? }` administrators.
- `POST /api/v1/guardian-suggestions/[id]/withdraw` the sender.

## Not in this version

Approving only some pupils; editing before approving; e-mail to administrators; telling the teacher by bell when decided (they see it on My classes); subject teachers; suggesting from the pupil's own page.

## Tests

API: the matrix (role, setting off, other branch, pupil not in their class, caps, duplicates, search privacy and rate limit, approve creates links and audit, new guardian reused, decline, double
decision, not your own, teacher cannot read others'). Unit: the phone mask and the input rules; the setting's key in the list of permissions. Browser: the teacher sends one for two pupils,
the administrator approves it, on desktop and phone, with accessibility checks and the 320px width.

## Found while testing (small fixes made in the same change)

Adding a sixth tab to Approvals pushed "Report cards" off the phone screen, and a click on a tab that is partly off the screen of the snapping strip (`scroll-snap` mandatory) can land as no click at all
(already known: `login-switch.spec.ts`). The four existing approvals/branch-profile browser tests that were failing on `dev` before this change turned out to be that and two other things, so they were fixed here:

- `approvals-screen.spec.ts` now opens tabs with the `openTab` helper (taps again until the tab is selected) and includes the new tab in its accessibility sweep.
- `SelfApprovalPanel`: choosing the branch that is already shown cleared the list and reloaded nothing, so it sat on "Loading..." for ever (only a synthetic change event does that, but the spec did).
  Only this panel was changed; eight other panels have the same reset-then-set pattern and were left alone.
- `LayoutPanel` "Show on the card": bare native checkboxes failed the 24 px touch-target check on desktop; they now use the shared `CheckboxField`.
