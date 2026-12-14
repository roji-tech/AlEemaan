# 0186: Access codes last one term; past results by setting

Requested by the maintainer, 2026-12-14: "we also want the PIN to be for that term only. guardians should also be able to view past results too based on admin settings. the PIN should be ALPHA-numeric". "PIN" is what the screens call the access code (task 0113).

## What exists already

- A guardian has one code for all their children; a pupil has their own. 8 characters, letters and digits without look-alikes, shown once, only a slow peppered hash kept.
- Sign-in: a child's admission number and the code, on the parent (or student) sign-in page, when the branch has that sign-in switched on (off by default).
- A code never expires.
- The portal shows every published term to whoever is signed in. No setting limits it.

## D1. A code is made for the current term and works only while it is current

- Making a code records the term it is for: the branch's current term (`Academics`, the term marked current). A pupil: one term (`StudentRecord.pupilCodePeriodId`). A guardian: the current term of each branch their children are in (`Guardian.codePeriodIds`).
- The code works for a child only while the child's branch still has that term as current. So it lasts through the holidays and stops the moment the school makes the next term current. No dates to compare and nothing to run on a timer.
- Sessions signed in with a code end the same way, at their next request.
- Guardian and pupil codes alike: a pupil code that never expired would open the same results and defeat the limit.
- A branch with no current term cannot make codes: "Set the current term first, under Academics."
- A guardian gets a child in another branch after their code was made: the code does not open that child until a new code is made.
- The right code for an ended term is answered plainly ("This access code was for an earlier term. Ask the school for a new one."), only after the code itself is proved right, so it tells a stranger nothing.
- Codes already printed: the migration binds each to today's current term, so they keep working until the next term.
- Screens: Guardians cards and dialog, a pupil's Guardians and Access codes dialogs say "Code for 1st Term" or "Code ended" (filter "No code for this term"). Slips print "For: 1st Term 2026/2027". A class sheet treats an ended code as no code, so the guardian gets a new one.

## D2. Past results are a portal setting

- A new line in Settings > Portal access, per branch, for pupils and for guardians separately: "Results of past terms". **On** by default, which is what families see today.
- Off: the Results tab shows the current term only. A branch with no current term shows its latest published term.
- Decided on the server; earlier terms are not sent at all. The unpaid-fees block is unchanged.

## D3. Letters and digits

Every new code has at least one letter and at least one digit (the alphabet already had both; a code could by chance be all letters).

## Not this task

- The older sign-in by date of birth or the guardian's phone or email (`legacyPortalSecrets`, on by default) is not a code and does not expire. While a branch leaves it on, the term limit is not enforced for that branch: turn it off under Settings > Sign-in access. Changing the default would lock out families who have no code yet, so it stays the school's switch.
- A code that opens one past term by itself, paid PINs, and making codes automatically when a term starts.

## Deploying

One migration (two new columns and the backfill). Production is migrated by the maintainer **before** the code is deployed there.

## Tests

Unit: letters and digits; the term rule; the setting's default. API: a code works, stops at the next term, says why; a new code works; a session ends; a second branch; no current term; past results on and off. Browser: the screens say the term and ended codes; the setting switch.

## Results (2026-12-14)

- **Found by the new API test and fixed:** reading a portal session rebuilt its contents field by field and dropped "signed in with a code", so such a session outlived its term. PR #477 was merged before this fix was pushed; it follows in its own pull request.
- **Test setup:** two older class-slip specs created the same 2026/2027 session that the new term helper creates; they now reuse it.
- Build, typecheck, lint and Prettier pass.
- Unit: 1801 passed; the one failure (a test database without the new migration) passes once migrated.
- API and integration, the areas this touches (159 tests): 157 passed, the 2 were the test setup above; the guardians file passes on rerun (27 of 27). The new term-code API tests pass.
- Browser, desktop and phone (guardians, Guardians tab, portal access, report card, portals, portal accessibility): 59 passed.
- Not run: the whole API and integration suite (about 2,400 tests, several hours).
- **Phone layout (checked at 360px):** a long code tag pushed a guardian card past the screen, and the Guardian column of Settings > Portal access was off-screen (that one predates this task). Tags now wrap, the two practice selects sit under the table, and the page's intro says families sign in with a code. Guardians and portal-access browser tests rerun after the change, desktop and phone: 29 passed.
