# Task 0196: one project for several schools, chosen by one setting

Requested 2026-12-24: first "a new copy of the project for AlIhsan", then, instead, "the same project but use a constants file or env to switch variables to make future updates easier". Status: built on
`claude/school-profiles`, tested on 2027-01-01 (see Results), not merged. **No migration.** [ADR 0016](../adr/0016-one-codebase-one-school-per-deployment.md) records the decision (proposed; the maintainer accepts it).

## What was asked for, and what it takes

One setting, `NEXT_PUBLIC_SCHOOL`, says which school a build is for. What differs between schools is in one file per school, `src/schools/<school>.ts` (two pictures, the logo of the app icons and a built-in stamp, are kept by school in files of their own); the rest of the code names no school.
Each school keeps its own deployment, database, secrets and domain, so a later fix is written once and no school can see another's data.

It is more than a change of names, because these were AlEemaan's own and sat in the shared code: its website (history, telephone, bank accounts of the fees), its logo and app icons, the stamp printed on
report cards, the four branches the set-up page makes, the headings of the printed cards, the sender names of e-mail and SMS, the names of the sign-in cookies and of stored files, the first letters of the school-fee payment references, and four report cards that a nursery and primary
school does not all have.

## Decisions

1. **Not set means AlEemaan**, because its deployments do not have the variable. A name that is not a school stops the build, and a server started for another school than it was built for refuses to start.
2. **AlEemaan does not change**: cookies, stored file names, papers, messages and pages are what they were.
3. **What a school has not given is left out, never borrowed.** No logo: its initials in the browser tab and the app icons, and no picture on its papers. No stamp: none is printed. No sender address: `EMAIL_FROM` has to be set; without it a message sent from
   Communication is a failed send that says so, and an invitation or a password reset is reported only in the server's log.
4. **The website of nine pages is AlEemaan's.** Another school's build answers 404 on those addresses, and its `/` is the start page with the sign-in links.
5. **What a school can type stays in Settings** (address, telephone, motto, principal).
6. **Names nobody sees are left alone** (browser storage keys, one broadcast channel): schools never share an address, so they never meet.
7. **A new school starts with its own report cards only** (`reportCard.cards`). The migrations write a school template for every printed card there is; the set-up page archives the others, and a superadmin can bring
   one back in Results > School templates. AlIhsan keeps the pre-school, basic and Arabic primary cards.

## AlIhsan's profile

Only the name, the kind of school and the town came from the school (its admission form: "Ihsan Nursery and Primary School, Ondo"). **To be confirmed or given by the school:** how the name is written, also in
Arabic; the branches (one, "Nursery and Primary", for now); address, telephone and motto; the logo and the stamp; the web address, the e-mail sender and the SMS sender name; its colours (AlEemaan's green for
now); and whether it wants web pages of its own.

## Adding another school

`docs/DEPLOYMENT.md`, section 9.

## Tests

`tests/unit/schools.spec.ts`: which value picks which school and what is refused; AlEemaan's values as they were, its cookie names included; no word left empty in a profile, and none of another school's
names in it; the website only for AlEemaan; no school's name in the text of a file under `src` (it lists 54 when run on the code before this task); only two files hold pictures; every page of the website asks
whether the school has one; the cards a new school starts with; the fee schedules are read by their own page alone. The guard knows names, towns and pictures; it cannot recognise a telephone or account number,
initials, or a name put together from pieces.

`tests/unit/schools.spec.ts` also fails when CI does not build a school that is in the list.

## Also changed on this branch (2026-12-31 and 2027-01-01)

- **The offline page (ISS-0025)**, for every school: `public/sw.js` no longer names an address that does not exist, so the browser keeps the page. Nobody had seen it before, and its text offered the Quick Tools, which are not on it: it now says that the app could not be reached and what to do. `tests/api/offline-files.spec.ts` asks for every address in the list, and `tests/e2e/offline-page.spec.ts` takes the network away in a browser and brings it back.
- **CI builds AlIhsan too** (job `other-schools`), so a change that breaks another school's build is seen in its pull request.
- **A 360 px phone (ISS-0026)**, for every school: long text in a card of the dashboard or of the teaching screens widened the page, and "More" in the bottom bar could not be tapped. The card grids now have one column that cannot grow past the screen (`grid-cols-1`). The code before this task did the same.
- **Browser and integration tests that failed for reasons of their own** are repaired; what each one checks is unchanged. Most read the screen before it had settled or loaded (a theme switch, a menu just opened, cards not there yet, a week still loading); others expected a link or a heading where it no longer is. `tests/support/theme.ts` now waits until nothing is in transition: with "reduce motion" every element has a very short transition, and a nested one starts only when its parent has finished.

## Results on 2027-01-01

On a shared and busy machine.

| Check | Result |
| --- | --- |
| Both schools' builds, type check, lint, Prettier, docs check | passed (4 lint warnings that were there before) |
| Unit suite (1,868) | passed |
| Integration, API and https suites (2,455) | passed |
| AlIhsan's build, from an empty database to report cards and an invitation | passed; nothing of AlEemaan's is shown |
| AlEemaan before and after: set-up, 15 signed-in screens and papers, the portal, the signed-out pages, and sessions carried over a release and a rollback | the same, but for what is meant to differ (the offline page's sentence and `/sw.js`; one class name on the dashboard, its picture unchanged) and a few pixels on three screens that also differ between two pictures of one build, or were gone when taken again |
| Browser suite, desktop and phone (1,872) | 1,764 passed, 100 skipped by the tests themselves, **8 failed**. The app was not changed afterwards; the tests at fault were repaired and their files run again, all passing. The whole suite was **not** run a second time |

**Not run:** a deployment of either school, and CI (it runs on a pull request).

## Not in this version

- A migration workflow for a second school's database (`docs/DEPLOYMENT.md`, 9.3).
- Colours per school, and web pages for AlIhsan.
- One sentence in Settings (New Academic Session: "3 terms for English branches, 2 terms for Arabic branches") is worded for AlEemaan's branches. It is true for AlIhsan too, whose branch gets three terms, and
  changing it would change AlEemaan's screen.
