# TASK-0160: Preview a report card template with empty scores

- **Requested:** 2026-12-05, by the maintainer: "can I be able to view a preview of all the templates with empty scores?", "under templates tab and School templates tab".
- **Status:** Live 2026-12-05 (#425 into master, #426 into prod)
- **Release:** no database change

## What it does

**Results > Templates** and **Results > School templates** each get **Preview** on every live template's card, and **Preview all** above the list. Both open one page (`/results/preview`). The preview is the template's report card with a made-up pupil ("Sample Pupil") and every score, total, grade, position and remark left empty. It can be printed. It is clearly marked as a sample.

| | Branch template | School template |
|---|---|---|
| Layout and options | the template's | the school template's |
| Marks columns and grade key | the scheme and scale the template gives a class | those in the school template; where it leaves them to each branch, a labelled stand-in |
| Traits | the template's | the school template's |
| Subjects | those of one of the template's classes, in class order, with a class chooser; sample subjects when it has no class | sample subjects, labelled |
| School name and address | the branch's | the school's |

A template whose scheme or scale is archived still previews, with the same warning as the Templates tab.

## Rules

- Read only. Nothing is stored, and no pupil's data is read.
- Who: the same people who can see that tab (checked by the API, not only the screen).
- No signature or stamp images, and no verification links: a sample must not look like an issued card.
- The cards are drawn by the same components as real ones (standard, the four school cards, the Arabic sheets), so the preview cannot drift from them.

## Verification

- [x] Unit: the sample card has no scores in any layout
- [x] API: each role, another branch, a template with no class, an archived scheme
- [x] Browser, computer and phone, with axe; print
- [x] `tsc`, lint, format, build

Run on 2026-12-05: `tsc`, lint, build, all unit tests (1733 passed), report card and template API specs (68 passed), their browser specs on computer and phone (one preview test failed on a mistake in the test; fixed and rerun, 2 passed on each). The preview screen was looked at on computer. Not run: the whole API and browser suites.
