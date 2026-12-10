# TASK-0172: An invitation can preset the classes and subjects a teacher gets; the accept page asks for a first and a last name

- **Requested:** 2026-12-09, by the maintainer, looking at the Invite someone dialog. In their words: "I also wanna be able to pre-set a users class as teacher and subject of classes taught, so it will be auto-set upon accepting invite. Also, I want the invitation acceptance page to [ask for] firstname and lastname that will be used as a User firstname and last name even in the staff record."
- **Status:** Designed, being built (branch `claude/invite-preset-teaching`, into `dev`).
- **Release:** **one additive migration** (`Invitation.staff_info`, a nullable JSON column). Nothing is read or changed in existing rows. It is NOT to be run on a hosted database without the maintainer's explicit word.

## What it will do

### A. The accept page asks for a first name and a last name

1. A person with no account sees **First name** and **Last name** (instead of "Your name"). Both are required. The account's name is "first last" (the account has one name field), and the **staff record** the person ends up on gets the same first and last name.
2. "The staff record the person ends up on" means all three ways it can happen: the record the invitation was sent from, an unlinked record of the branch with the same e-mail, or the record made for them (task 0112). The names typed here replace the record's first and last name; its title, middle name and everything else stay.
3. When the invitation was sent from a staff record, the two boxes **start filled with that record's names** (the person only confirms or corrects them). A typed-in invitation has no names to offer, so the boxes start empty.
4. A person who already has an account (joining a second branch) is not asked: their name is theirs already, and nothing about their record changes.
5. The API takes `firstName` and `lastName` instead of `name`. The same safety rule as every name in the app (`checkName`: no control or direction-override characters, not blank, not invisible-only) is applied to each, plus the staff record's limit of 80 characters each and the account's 100 for the whole.

### B. An invitation can preset a teacher's classes and subjects

6. In **Invite someone**, for the role **Teaching staff** and **one branch**, a section **Classes and subjects (optional)** lists rows. Each row is one class arm, with a **Class teacher** switch and the **subjects** the person will teach there (only the subjects that class studies, as when assigning on the staff record). "Add a class" adds a row; a row can be removed. With several branches chosen the section is not offered (classes belong to one branch) and says so.
7. The preset is saved **on the invitation** (also when it is saved as a draft, and re-saving the draft changes it), as `{ arms: [{ classArmId, classTeacher, subjectIds }] }`.
8. **On accept**, in the same transaction that makes the membership and the staff record, the preset is applied to the person's staff record:
   - **Subjects:** each (arm, subject) becomes a subject assignment, the very rows "Assign" on the staff record makes, with the same audit entry (`STAFF_ASSIGNED`). Already-assigned pairs are left alone.
   - **Class teacher:** if the arm has **no class teacher who signs the report cards**, the person becomes it; if it has one, the person is added as one of the **other class teachers** (task 0152). An existing class teacher is **never replaced**. Audited like an administrator's change (`CLASS_TEACHERS_SET`). The arm is locked while it is changed, as the administrator's change locks it.
   - Anything that is no longer valid at that moment (a class or subject archived since, a subject the class stopped studying, an arm already holding the most class teachers a class may have) is **skipped, not failed**: the person still joins. What was applied and what was skipped is written in the audit entry of the acceptance, so nothing is lost silently.
9a. **Only what exists is offered.** The dialog lists only the live (not archived) classes of the chosen branch, and for each class only the live subjects it studies, so the refusals below are not shown to a person using the screen; the server still checks all of it. Changing the role, the branch or the number of branches clears the rows.
9. **Who may set it:** an administrator who administers that branch (the rule of every invitation). A preset is refused (400) for any role but Teaching staff, for several branches, and when it names a class arm or subject of another branch, an archived one, or a subject the class does not study. The server checks all of it; the screen only helps.
10. **Not preset:** an invitation sent from a staff record (that record already carries its own assignments, which stay with it), and the bulk file (it has no column for it; ask if wanted).
11. The Pending invitations list says when an invitation carries a preset (for example "Preset: class teacher of 1 class, 5 subjects"), so an administrator can see what accepting will do.

## Decisions

- **A JSON column, not a table.** The preset is read once, at accept, and every part of it is checked again then (classes and subjects are archived, never deleted, so nothing can dangle). A table of rows with composite keys would add three tables' worth of migration for no extra safety. The shape is checked by a strict schema on write and on read; a column that does not parse is ignored, never applied.
- **Teaching staff only.** The maintainer said "teacher". An administrator who also teaches can be assigned on the staff record afterwards; widening later is one line.
- **Never replace an existing class teacher.** An invitation is a forward-looking instruction written days before it is accepted; by then the class may have a teacher. Replacing would silently remove someone's signature from the report cards. The new teacher joins as one of the other class teachers, and the administrator can make them the signer in one click.
- **Skip, do not fail, at accept.** The person is waiting at a link; a stale class must not stop them joining. The skip is recorded.
- **The names typed by the person win over the record's.** That is what was asked. They are shown pre-filled from the record so a correct name is not retyped, and the change is audited (before and after) on the staff record.
- **Reuse, not copy.** The class and subject lists come from the endpoints the staff screen already uses (administrator of the branch), and the "may this subject go to this arm" check is one function now used by "Assign" and by accepting, so they cannot drift (the class-categories work will extend that one function).

## Security notes

- **Authority first.** A preset is checked only after the rule every invitation passes (the inviter administers the branch, and may invite that role there); a branch administrator of branch A can never name a class of branch B (the class lookup is scoped to the invitation's branch).
- **Checked twice.** At creation (400 on `body.teaching`, nothing written) and again at accept, inside the acceptance transaction, with the same function (`assertPreset` / `pairProblems`). The stored JSON is only a request: it is parsed with a strict schema (unknown keys refused, 30 classes, 40 subjects a class, 120 lines in all) and a value that does not parse is ignored.
- **Role re-checked at accept.** The preset is applied only when the invitation's role is Teaching staff, whatever the column holds.
- **No double application, no race.** The invitation is claimed first (single use); the class teacher change locks the class rows in sorted order, as the administrator's change does.
- **Nothing leaks.** The API returns a summary (counts) and never the stored value or the class ids; the preview shows the staff record's names only to a person with no account who is not signed in, and still masks the address.
- **What an attacker gains from a wrong address.** A person who controls the address the invitation went to gets what the invitation gives, now including the preset classes. That is the same trust the role already carries; it is limited by single use, the 7-day expiry, revocation, the visible "Preset" line in the pending list, and the audit entries (`INVITATION_CREATED`, `INVITATION_ACCEPTED` with what was applied and skipped).

## Verification (to be ticked as run)

- [x] unit: the preset's schema (shape, limits, duplicates); names rule.
- [x] integration (`tests/integration/invitations.spec.ts`): accepting applies assignments and class teacher; no replacing of an existing signer; stale class/subject skipped and recorded; a preset on a non-teaching role is not applied; names reach the account and each of the three staff-record paths.
- [x] API (`tests/api/invitations.spec.ts` and new): create and draft with a preset; refusals (other role, several branches, other branch's arm, archived, subject not offered); accept takes first and last name; name validation; pre-fill from the record.
- [x] browser (desktop and phone): the Invite dialog's section, and the accept page's two boxes, with the accessibility check.
