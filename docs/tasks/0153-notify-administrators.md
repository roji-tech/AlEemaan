# TASK-0153: Tell administrators when a class teacher adds or changes a pupil

- **Requested:** 2026-12-03, by the maintainer.
- **Status:** Built; released 2026-12-04 (release 2).
- **Release:** database in release 1, feature in release 2

## What was asked

"When a class teacher adds new or edits a student info, I want a notification to be sent to the superadmin and branch admin."

## Design

**Who is told:** every superadmin and the administrators of that branch, except the person who acted.

**When:** someone who is **not** an administrator (a class teacher) adds a pupil, changes a pupil's details, or sets or removes their photo. A save that changes nothing tells nobody.

**In the app:** a bell in the top bar of administrators with the number unread. The list shows who did what, to which pupil, in which class, and when; each line opens the pupil. "Mark all as read".

**By e-mail:** at most **one an hour** for each class teacher and branch, so a morning of corrections is one message. It names the teacher and the branch, **never a pupil**. A switch per branch, "E-mail administrators when class teachers add or change pupils", on by default. E-mail goes out only where the e-mail service is set up (the live site's settings list `RESEND_API_KEY` and `EMAIL_FROM`; names checked 2026-12-03, no message sent from there).

A photo given while the pupil is being added is part of adding them, not a second notice.

**Data:** `StaffNotification`, one row for each person told. It keeps the names of the changed fields and the class label, **never the values**. Rows older than 90 days are removed.

**Access:** a person reads and marks only their own, and only for branches they still administer.

**Safety:** telling is done after the change is saved. A failure to tell never undoes or fails the teacher's save.

## Verification

- [x] API: who receives; who does not; reading another person's; removed administrator
- [x] E-mail once per hour, no pupil name, switch off (test mailbox; no real e-mail sent)
- [x] Browser: bell, count, open, mark all read
- [x] `tsc`, lint, format, build, migration check
