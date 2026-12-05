# TASK-0156: Resend several invitations at once

- **Requested:** 2026-12-04, by the maintainer: "on the user invitation page, I wanna be able to select multiple for resending invite".
- **Status:** Live 2026-12-05 (#425 into master, #426 into prod)
- **Release:** no database change

## On the screen (Users, Pending invitations)

- A tick box on every invitation that has been sent (waiting or run out). A **draft** has none: it is sent with **Send** or **Send all drafts**.
- **Select all** ticks every one of them, on every page of the list.
- With something ticked, a bar stays at the top of the list: how many, **Select all**, **Clear**, and **Resend N invitations**.
- Afterwards the page says how many went, and why any did not. What could not go because of a limit stays ticked.
- No extra confirmation, like **Send all drafts**: the button says how many e-mails it will send.

## The request

`POST /api/v1/invitations/resend { ids }`, administrators only, 1 to 20 ids. The screen sends longer selections in batches of 20.

Each invitation is resent by the same function as the single **Resend**: a new link and seven days, the old link dead, one audit entry. Each id gets its own answer:

| Answer | Meaning |
|---|---|
| `sent` | a new link was made and an e-mail queued |
| `gone` | not an open, sent invitation the caller may see (accepted, revoked, draft, another branch, unknown) |
| `recent` | resent too often just now (3 in five minutes, the single Resend's limit, shared with it) |
| `rate-limited` | the administrator's own limit was reached; this one and the rest were left alone |

## Limits

- Per invitation: 3 in five minutes (as before).
- Per address: 5 e-mails in five minutes (as before).
- Per administrator: **200 resends in five minutes** through this request, the same ceiling as inviting from a file.

## E-mails

- One person ticked for several branches with the same role gets **one e-mail** listing a link per branch (as when inviting to several branches).
- A resend kills the old link, so a lost e-mail leaves the person with none. The e-mail service refuses requests that come too fast (HTTP 429). Such a send is now **tried again** after a pause, up to three times in all. This helps every e-mail the school sends.

## Verification

- [x] Unit: the message after resending; the e-mail retry
- [x] API: several at once, each answer, one e-mail for one person, limits, roles, another branch
- [x] Browser: tick, select all, resend, phone width, axe

Run on 2026-12-04: `tsc`, build, all unit tests (1723 passed), invitation API tests (67 passed), the Users page in the browser (22 passed on computer, 22 on phone; run again after the last layout change), lint and format on the changed files. Screens looked at: list and grid, computer and phone. Not run: the whole API and browser suites. Not tried with the real e-mail service: the retry is tested against a stand-in.

Found on the way: the test "Branches and Settings are superadmin pages" had not matched phones since task 0151 (there "Branch settings" is under **More**). The test is fixed; the app was right.
