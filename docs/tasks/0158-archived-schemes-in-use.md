# TASK-0158: An archived scheme that a result template still uses

- **Requested:** 2026-12-05, by the maintainer, with four screenshots: "something is wrong here".
- **Status:** Live 2026-12-05 (#425 into master, #426 into prod)
- **Release:** no database change

## What went wrong

1. Mark entry for a class was blocked: its result template used an archived assessment scheme.
2. **Archiving never checked** whether a result template used the scheme, so this could be done without a warning.
3. **Restore was refused** ("This branch already has a default scheme"), so the only way back was to archive the working default.
4. **Delete was offered**, its window said "Nothing uses it", then the server refused and said to "Archive it instead" for a scheme already archived.
5. Archived cards were labelled "Branch default", and Results > Templates showed the archived scheme's name with no warning.

## What changes

| | Rule |
|---|---|
| A | **Archive is refused** while a live result template uses the scheme (409, naming the templates). The same for a grade scale used by a live template or chosen for a class. Making a new version is unaffected. |
| B | **Restore always works for a branch scheme whose place is taken:** it comes back as a scheme that is **not the default** (templates can name it; "Make default" is there). The current default stays. A class's scheme is still refused while that class has another live one. |
| C | **Delete is not offered** while a template uses the scheme, and the refusal names the templates and what to do. |
| D | Each scheme card says which result templates use it. "Branch default" is only on the live default. An archived scheme that a template still uses is warned about. Archived cards (schemes, grade scales, result templates) also have a coloured left edge. |
| E | Results > Templates warns on a card whose scheme or scale is archived with nothing replacing it; the mark entry message names the scheme and both ways out. |

Nothing falls back to another scheme by itself: marks must not be taken on a structure nobody chose.

A template counts as using a scheme when it names that version or an older version that it replaced. Archived templates do not block archiving, but still block deleting (the database keeps the link).

## Verification

- [x] Unit
- [x] API: archive refusals (scheme, scale), restore as non-default, delete refusal naming templates
- [x] Browser, computer and phone, with axe
- [x] `tsc`, lint, format, build

Run on 2026-12-05: `tsc`, lint, build, format of the changed files, all unit tests (1730 passed). Related API specs: 140 tests, one failing on a mistake in the test; related browser specs on computer (46) and phone (17), two failing on mistakes in the tests. Fixed and rerun with the neighbouring specs: API 31, computer 19, phone 7, all passed. Not run: the whole API and browser suites.
