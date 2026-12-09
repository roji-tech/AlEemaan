# Task 0167: Invitation history links to the person's profile (requested 2026-12-05)

The maintainer asked that Users > Pending invitations > Show history should let an administrator open the person an invitation became.

## What it does

- An **accepted** invitation shows a "View profile" link. If the invitation was sent from a staff record it opens that person's file (`/staff/<id>`); otherwise it opens Users searched for the invitation's e-mail address.
- Revoked, deleted-draft and run-out invitations have no link: nobody joined.
- The history API now returns `staffRecordId` for accepted invitations only. Nothing else about the person is added; the staff file and the Users page apply their own access rules, so a link a viewer may not open shows the usual "not found".

## Decisions

- No new account id is sent to the browser; the e-mail search is enough for users who were not staff, and it respects the Users page's own scope.
- No migration (`acceptedById` and `staffRecordId` already exist).

## Tests

`tests/unit/review-view.spec.ts` (link rules, incl. an e-mail with `+`). Not covered by a browser test.
