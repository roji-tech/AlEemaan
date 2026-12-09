# TASK-0173: The right header on the report cards; the card PDF the same on a phone; several classes on the broadsheet, and nothing cut off its PDF

- **Requested:** 2026-12-09, by the maintainer, after the cards of 0171 were released: "make sure the report card preview is responsive on mobile and the download on mobile remains the same as large screens", "make sure we have the right headers", "we need to be able to display multiple classes and download multiple classes in one PDF on the broadsheet", and, of the broadsheet PDF, "the extreme right part ... is being cut off due to space, you can either reduce the margin ... or increase the paper size".
- **Status:** built, tested, in a pull request into dev. No migration, no schema change, no new API route.

## 1. The right header on the cards

The production preview printed "AL-EEMAN" and then "AL-EEMAAN SCHOOLS", with no address and no motto, while the school's paper cards say "AL-EEMAN NURSERY AND PRIMARY SCHOOL", the address and "Motto: Second to none".

- **Cause (data):** the header is read from the branch's school details (Settings > School details: "School name on report cards", Address, Motto), which fall back to the school's. Nobody had filled them in, so the name was the generic default `Al-Eemaan Schools` and the address and motto were empty.
- **Cause (code):** the big word was found by a pattern that knew only the spelling "Eeman"; "Al-Eemaan" did not match, so the default "Al-Eeman" was printed and the whole name after it.
- **Fix:** `src/lib/results/card-header.ts` (pure). `cardHeader(school, primary)`: a name the school set is printed as it is; the generic name (what an unnamed school has, found without regard to capitals or spacing) gives way to the paper header of the card's level: **"Al-Eeman Nursery and Primary School"** on a pre-school or basic card, **"Al-Eeman School of Science and Arabic Studies"** on a junior or senior card; an empty address or motto becomes the paper's. `splitBrand` finds the big word in either spelling and no longer repeats it. The school can still set its own in Settings; what it sets wins.
- `DEFAULT_SCHOOL_NAME` moved to `src/lib/settings/school-defaults.ts` (client-safe); `school-settings.ts` re-exports it.
- **Known / for the maintainer:** the paper header names, address and motto are in the code as the fallback (they are the school's own text from its printed cards); setting the branch details in Settings replaces them. The classic (non-template) card and the public pages are not touched.

## 2. Responsive preview on a phone; the same PDF from a phone

- **The preview is responsive** (the template cards are container-query cards): checked at 390 px for all four cards with a page-width test (`scrollWidth` 390 = `clientWidth` 390, no sideways scroll of the page): the header wraps, the pupil block is one column, the attendance table stays four columns, the comment boxes stack; the wide subjects table scrolls sideways inside the card, as on any phone.
- **The download was not the same:** the PDF was drawn from the card as it stands on the screen, so a phone downloaded the phone layout (one column, wrapped facts) scaled onto an A4 page. Now `captureAtFullWidth` (`src/lib/academics/pdf-export.ts`) draws the PDF from a copy of the card laid out at the card's full width (794 px, A4's 210 mm; far off to the left, for the moment the picture takes, then removed), so the PDF is the same on every screen, including a narrow desktop window. The width is set through the style object, which the content security policy allows.
- Printing from the browser is unchanged (the print dialog sets the page).

## 3. The broadsheet: several classes at once, and nothing cut off the PDF

- **Several classes:** in Results > Broadsheet (and its full page) the Class list is now a list of checkboxes (Classes, with Select all and Clear), in the order of the class list. Each chosen class is loaded with the existing one-class API (four at a time), shown one under another, printed with each class starting on a new page, and downloaded in **one PDF** (button "Download PDF (n classes)", file `Broadsheet_<n>_classes_<session>_<term>.pdf`; one class keeps its old name). `?arm=` takes one class or several separated by commas, so "Open full page" carries the whole choice. No API change: each request is checked by the server as before (the branch, and a class teacher's own classes).
- **The cut-off:** the PDF's page was a box 1060 px wide, and a table with many subjects is wider than that, so the picture of the page lost its right-hand columns (the "Verbal Reasoning" column in the maintainer's file). The page is now `min-w-[1060px]` and as wide as its table needs.
- **Margin and paper:** margins are 6 mm all round (were 8). Each page is put on the **smallest sheet that keeps the table at 80% of its on-screen size or more: A4 landscape, else A3 landscape** (a class of 17 subjects goes on A3; one of 12 stays on A4 at about 85%). The two choices the maintainer offered (smaller margin, bigger paper) are both used, in that order. An A3 file prints on A3, or scaled to A4 by the printer's "fit to page".

## Security notes
- The card PDF copy is a clone of what is already in the page (no new data, no HTML from outside); it is removed in a `finally`.
- The multi-class view calls the existing authorised route once per class; the class ids come only from the server's own option list (a comma list in `?arm=` is filtered against it), at most four requests at a time; a failed class is reported and the others still show.
- The header text is rendered by React (escaped); the fallback strings are constants.

## Verification
- [x] unit (`tests/unit/card-header.spec.ts`): unnamed school gets the paper header by level; the school's own wins; spaces and capitals; both spellings; the generic name is never repeated.
- [x] browser (`report-card-traits.spec.ts`, desktop and phone): the pre-school and senior cards print the paper header, address and motto, and not "Al-Eemaan Schools".
- [x] browser (`results-screens.spec.ts`, desktop and phone): two classes chosen, two sheets, one PDF of two pages, both on A3 for a 17-subject table; Clear and Select all.
- [x] by hand: the real card PDF (senior and pre-school) downloaded on a desktop viewport and on a phone viewport: both one A4 page, same layout when rasterised and diffed (only the per-run random pupil/class names and text anti-aliasing differ).
- Not run: a printout; the whole API and e2e suites (CI runs build, unit, typecheck, lint, format).
