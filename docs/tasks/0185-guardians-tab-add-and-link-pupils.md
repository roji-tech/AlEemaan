# TASK-0185: Add guardians and link several pupils from Users > Guardians (requested 2026-12-14)

The maintainer: "on the /users page, under guardians tab, we need to be able to add guardians for students and be able to connect a guardian
to multiple student and display a guardian with multiple student with good UI/UX".

## What exists already

- `Guardian` and `StudentGuardian` are many to many (task 0113): one person, many children, across branches. **No migration.**
- A guardian is added only from the pupil's side (pupil's form, or Guardians in the pupil's Actions list), one pupil at a time.
- The tab lists guardians with a child *count*; the children's names show only after opening a card.

## What this adds

### D1. The tab shows the children on each card

Each card lists up to 4 of the guardian's children in the viewer's branches (picture or initials, name, class), then "+N more". A child the
guardian is blocked from is marked. Children in branches the viewer does not run stay a number only, never a name (unchanged rule).

### D2. "Add guardian" on the tab

One dialog: the guardian's name, phone and e-mail, then **the children**: a search by pupil name or admission number, "Add" on each result,
and for each chosen pupil the relationship and, when they already have a guardian, "Make main contact". The first guardian of a pupil is the
main contact (unchanged rule).

So the same person is not typed twice: once a whole phone number or e-mail is written, a guardian the viewer can see with it is offered
("Add the pupils to them instead"). The server also reuses a guardian with the same phone (or e-mail) **and** name, and says so.

### D3. Inside an opened guardian

- "Add children": the same pupil search, without the ones already linked.
- Per child: relationship, "Make main contact", and "Remove" (asks first). Block and Unblock stay as they are.

### D4. From the pupil: an existing guardian by name

The pupil's Guardians dialog (Actions list) found an existing guardian only by the whole phone number or e-mail. It now searches by name,
phone or e-mail (the tab's own search, so the same reach), and says "Already a guardian" for those linked. Nothing found: a new guardian is
started with what was typed.

## API

| Route | Body / query | Notes |
| --- | --- | --- |
| `GET /api/v1/guardians` | as before | each card gains `kids` (up to 4) |
| `GET /api/v1/guardians/pupils?q=&guardianId=` | search, at least 2 characters | at most 10 live pupils **in branches the caller administers**, with class, branch, picture, their guardians' names, and `linked` |
| `POST /api/v1/guardians` | `{ name, phone?, email?, children: [{ studentId, relationship?, isMain? }] }` | phone or e-mail required; 1 to 20 pupils |
| `POST /api/v1/guardians/[id]/children` | `{ children: [...] }` | guardian must be in the caller's reach |

## Security

- Administrators only (`roles: [ADMIN]`).
- Every pupil named is checked against the caller's scope: the caller must administer **each pupil's** branch. One unknown or out-of-reach
  pupil refuses the whole request (404, the same answer for both), and nothing is written. One archived pupil: 409, nothing written.
- One transaction. Each link is audited as today; the pupil's mirrored guardian columns are updated by the same single writer.
- A new guardian always has at least one child, so a branch administrator can never create a record they cannot then see.
- The pupil search never returns a pupil of a branch the caller only teaches in.
- A block is not lifted by linking again: linking changes relationship and main contact only.

## Not in this task

Merging two guardian records that are the same person; importing guardians in bulk; a "more than one child" filter.

## Tests

- Unit: request rules (duplicates, limits, contact required).
- API (`tests/api/guardians-tab.spec.ts`): create with two pupils; reuse by phone and name; add children; search scope; refusals (other
  branch, archived, unknown guardian, teacher) with nothing written; block stays after relinking.
- Browser (desktop and phone, with axe): add a guardian with two pupils, see both on the card, add a third, change relationship, remove one.

## Result (2026-12-14)

Built as above. One fix found by looking at the screens: on a phone, the panel that "Change" (and "Block") opens under a child started below the screen, so the tap seemed to do nothing; it now scrolls into view.

Run locally: unit 1799 passed; API (`guardians`, `guardians-tab`) 35 passed; browser, desktop and phone (`guardians`, `guardians-tab`, `bulk-admission`, `class-teacher-tools`) 23 passed, with axe checks on the new screens. The whole API, integration and browser suites were not run.
