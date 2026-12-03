# TASK-0151: A settings page for branch administrators

- **Requested:** 2026-12-03, by the maintainer ("confirm that branch admins have access to their settings").
- **Status:** In `dev` (#406, 2026-12-03). Not yet on `master` or `prod`.
- **Release:** 1 (no database change)

## What the check found

Every branch-level setting accepts a branch administrator in the API, for their own branch only. The screens were another matter:

| Setting | Branch administrator's screen before |
|---|---|
| Staff access switches | Academics, Staff tab, a folded section (hidden on "All branches") |
| Report signatures and stamp | Results, Templates |
| Branch details on report cards | Approvals, Report cards |
| Student and parent sign-in | Users |
| Programs switches for the branch | **None** (API only) |
| Suspending in the branch | **None** (API only) |

## Design

- A new page **Branch settings** (`/branch-settings`), in the menu of administrators who are not superadmins. Tabs: Staff access, Branch details, Report signatures, Sign-in access, Programs, Discipline (suspending).
- **No new rights.** It shows the same panels over the same APIs, which already check the branch.
- **Settings** stays the superadmin's page, as before (task 0101).
- The old places keep working.
- Superadmin only, unchanged: school-wide profile, portal access, who approves results, self-approval grants, what needs approval.

## Verification

- [x] Browser: a branch administrator opens it and changes a switch
- [ ] No test asserts that only their own branch is listed (each API behind the tabs checks the branch)
- [x] A teacher and a superadmin are not offered it
- [x] `tsc`, lint, format, build
