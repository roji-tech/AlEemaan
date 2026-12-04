# TASK-0155: A notice when the term is about to end

- **Requested:** 2026-12-04, by the maintainer ("a sticky notification ... when it remains 10 days").
- **Status:** Built and tested; not yet live
- **Release:** no database change

## Design

- **When:** from 10 days before the **current term's end date** (of the active session) through that day: "in 10 days", "tomorrow", "today". Nothing after it, and nothing for a term with no end date.
- **Who:** staff, for the branches where they are staff (a superadmin: all). Not parents or pupils.
- **Where:** a bar just under the top bar that stays while the page scrolls. A floating box in a corner would cover the bell and the account menu, mostly on phones.
- **Several branches:** each line names its branches.
- **×** hides it for the rest of that day, in that browser (`localStorage`); it is back the next day.
- The day is the viewer's own calendar day. The page layout reads the terms once per full page load.

## Verification

- [x] Unit: the window, the words, grouping
- [x] Browser, computer and phone: shown, stays, hidden for the day, not for more than 10 days or another branch, axe
- [x] `tsc`, lint, format, build

Run on 2026-12-04: `tsc`, build, all unit tests (1721 passed). Browser: computer 62 passed, 11 skipped (the term notice, the subjects window, the shell, staff screens, bulk classes and subjects); phone 24 passed. Lint and format on the changed files. Not run: the whole API and browser suites. Not tried on a live site.

The browser runs showed deadlocks in the test database between emptying it and a request a page still had open. `tests/support/db.ts` now tries the emptying again.
