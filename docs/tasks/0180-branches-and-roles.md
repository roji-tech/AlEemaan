# 0180: One person, different roles in different branches

- **Status:** In Progress
- **Requested:** 2026-12-10, by the maintainer: "I wanna be able to assign a user to multiple branches as Admin; for example, an Admin in branch A and branch B and can also be an ordinary teaching/non-teaching staff in Branch C".
- **Target branch:** `claude/branches-and-roles`
- **Database:** no migration. `Membership` already holds one role per person per branch.

## 1. What exists today

- The data and every API check are per branch: `resolveBranchRole`, `adminScope`.
- Users > "Add to another branch" sends an e-mail invitation, one branch at a time.
- Academics > Staff > "Transfer or add to another branch" adds at once, never as administrator.
- So the wanted mix needs several steps, and some screens get it wrong:

| Screen | Fault for a person who is admin in A and B, staff in C |
| --- | --- |
| Overview | Counts include branch C (pupils, classes, people) as if administered |
| Attendance, Timetable | Admin controls shown in C (the server then refuses) |
| Finance | Only the first branch the person joined can be picked; none if that one is C |
| Announcements | The composer is locked to the first branch joined |
| Communication | Branch C is offered, and its send is refused |

## 2. Design

### 2.1 "Branches and roles" window

Users > a person's menu > **Branches and roles**. Superadmin only, never on yourself.

One row per branch, with a choice: **No access**, **Administrator**, **Teaching staff**, **Non-teaching staff**. Save applies every change together or none of them, at once, without an e-mail.

- A pupil's or parent's membership is shown and left alone.
- A suspended or terminated membership is shown and left alone: it is lifted on its own screen, which records why.
- Making someone an administrator anywhere asks for your password or authenticator code.
- **No access** deactivates the membership (history stays). Added again, it is reactivated.
- A new staff role puts the person on that branch's staff list, so classes and subjects can be given to them. Details are copied from their record in another branch when there is one.
- Rights tied to a role (approving results, reading form results) go when the role no longer allows them.
- Removing the last superadmin's last branch is refused. A person left with no branch is signed out.
- Every change is in the audit log.

### 2.2 Screens follow the branch

Each screen above asks "may this person administer **this** branch?" instead of "are they an administrator anywhere?". Menus still show an admin page to someone who administers any branch; inside it only their branches are offered.

### 2.3 API

`GET` and `PUT /api/v1/members/[id]/branches` (`[id]` is any of the person's memberships). Superadmin only. `PUT { roles: [{ branchId, role | null }], stepUp? }`.

## 3. Tests

- Who may: superadmin only; not on yourself; password needed to make an administrator.
- Add, change, remove and re-add; all or nothing; audit entries; staff list.
- A mixed person: admin routes answer in A and B and refuse in C.
- Screens on computer and phone, both themes, with axe.

## 4. Not included

- Roles finer than the four above.
- Letting a branch administrator grant roles in other branches.

## 5. Verification

- [x] Type check, lint, format, build
- [x] Unit, API, integration and the affected browser tests

Results (2026-12-10): unit tests in CI; API files for the screens touched, 232 passed; integration, 368 passed; browser files for the screens touched on desktop and phone, 181 passed, 6 skipped and 10 failed. All 10 were faults in the tests (an assumed list order, an unpublished result the database does not allow, a tab clicked before the page was interactive); the three files were corrected and re-run, 33 passed.
