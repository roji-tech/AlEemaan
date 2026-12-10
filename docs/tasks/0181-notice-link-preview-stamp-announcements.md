# 0181: A direct link in the notice e-mail, the stamp on previews, and announcement rules per branch

- **Status:** Completed
- **Requested:** 2026-12-10, by the maintainer: "can we use a more direct link here" (the class-teacher notice e-mail) and "I also wanna be able to print the school stamp on preview based on settings". The third item was found while reading the code.
- **Database:** no migration.

## 1. Direct link

The e-mail linked to the overview and asked the reader to open the bell. It now links to `/dashboard?notices=1`: the notifications arrive open (after signing in, if needed), and the button says **See what changed**. E-mails already sent keep the old link.

## 2. Stamp on previews

Settings > Report signatures has **Print the stamp on previews too** (off unless asked). An administrator's preview of the current session's unpublished results then carries the stamp, at the school's size and position, and no signatures. Such a preview also **prints** the words "Preview: some of these results are not published yet", which an unstamped preview shows on screen only, so it cannot pass for the published card.

## 3. Announcements (security)

- Editing could set a branch announcement's branch to empty, which made it school-wide: the create route forbade that to all but a superadmin and the edit route did not. The edit route now applies the same rules, including for the target branch and class.
- A person was judged by the first branch they ever joined: an administrator of a second branch could not manage its announcements and did not see them. Each branch is now judged by the role held there, and someone with no access left to a branch no longer changes what they wrote in it.

## 4. Verification

Unit, API, integration and browser tests of these screens (see the pull request).
