# TASK-0166: Redesign the four report cards, with the formal colour back

- **Requested:** 2026-12-09, by the maintainer, after the paper-style redraw of [0165](0165-report-card-paper-layout.md): "the changes are not yet satisfying, I need to carefully redesign the report cards, I want the formal color back also". Then, with the photos of the paper cards: "the designs will be close but colourful, and there will be adjustment or repositioning to make things within and UI/UX good looking".
- **Status:** Built, in a pull request into `dev`. Waiting for the maintainer's look (see "What the maintainer checks").
- **Release:** no database change

## What was wrong with 0165 (found by looking at it, which nobody had done)

- **On screen it cut rows off.** The card was forced to an A4 shape on screen, so with 12 subjects only 10 rows and no TOTAL row were visible.
- **The sideways headings were cut off** ("Mark obtainab…").
- **The two trait tables were uneven** (6 rows beside 13) and left a hole.
- **A tall card was cut across a row** when the PDF was made.
- **It was grey.** The green header that the existing test (`report-card-traits.spec.ts`) expects was gone.

## What it is now

Same four cards, same data and wording as the paper (header, pupil block, 1. Attendance, 2. Cognitive ability / Performance in subjects, the trait tables, comments, "Next term begins"), in the logo's green:

- **Header** is the green band: the logo on a white tile (in colour), "AL-EEMAN" large on pre-school and basic, the school name on junior and senior, the address on a darker green strip.
- **Report card** title with the level, Term and Session in small boxes, the pupil block as a light green panel with dotted lines, numbered section titles.
- **Tables:** dark green heads with white text, light green stripes, a light green TOTAL row, sideways number headings that wrap in two lines instead of being cut off.
- **Trait tables** stand in two columns; each goes under the shorter column and the shorter table's rows are taller (as on the paper), with the Scale box under it. On pre-school and basic the three comments stand in one row.
- **One place for the colour:** the `GREEN` object at the top of `TemplateReportCard.tsx`. Change it there and every part follows.
- **No fixed height.** The card is as tall as its content, so nothing is ever cut off on screen or in print. The widths follow the card's own width (container queries), not the window's, so the PDF (a picture of the card at 746 px wide) looks the same from a phone as from a computer.
- **The PDF cuts a long card between rows.** In `lib/academics/pdf-export.ts`: a card up to 15% taller than A4 is shrunk to one page (as before); a taller one is cut at the last row or block end that still fills most of the page (blocks marked `data-pdf-keep`: header, pupil block, attendance, the trait tables, the comments), never through a row.
- Colours are kept when printing; text on the dark green is white and everything else is black on white or on a very light tint, so a black-and-white print stays legible (looked at in grey).

## Also fixed in this change

- **`CardsPanel.tsx`: the class PDF was built and downloaded twice** (the same effect was there twice; found in [0164](0164-report-card-history-and-pdf.md)). One is removed; a browser test now counts the downloads.
- **Two out-of-date tests** that failed on `dev` before this change: `broadsheet-rules.spec.ts` (the remark limit is 120, the test said 200) and `api/broadsheet.spec.ts` (a pupil's name has a random ending).

## Looked at (screenshots sent to the maintainer)

| Card | Subjects | Terms | Where |
|---|---|---|---|
| Basic | 12 | 3 | computer, the real PDF, print |
| Basic | 20 | 3 | the real PDF: two pages, cut between rows |
| Pre-school | 14 | 3 | the real PDF |
| Junior | 12 | 3 | print in grey |
| Senior | 14 | 3 | the real PDF; phone |

Junior with 8 subjects and one term, and senior with 20 subjects, were also made as PDFs (one page each).

## What the maintainer checks

- Compare with the paper photos and say what differs. Chosen on purpose (the maintainer allowed repositioning): the lines to write on are filled with the data, the 5-4-3-2-1 tick grid is kept, sections are numbered, comments are boxes, the three comments of the pre-school and basic cards stand in a row.
- The green is the logo's `#1a6b5a`. If another shade is wanted, it is one line.

## Not part of this

The portal's Download (still the old HTML file), the generic card used where a class has no template, the Arabic sheets.

## Verification

The commands and counts are in the pull request description.

## Changes after the first look (2026-12-09, the maintainer)

- The school's address now sits directly under the school's name inside the green header band, not in a separate strip.
- In the comment boxes the remark text starts after a colon straight after the label ("CLASS TEACHER'S COMMENT: …") on the same line while there is room, and wraps under it when the text is longer. The parent's box shows its label with a colon and keeps room to write.
- To make the card shorter: the sideways headings of the subject table are capped lower (17 mm, was 23 mm) and wrap in two lines, "Continuous assess. score" is now "CA score", and the pupil block is three columns wide when the card is wide enough (three rows instead of four).
- The left and right margin of a report card page in the PDF is 7.2 mm (9/10 of the 8 mm it was); the top and bottom stay 8 mm.
- A remark of 120 characters (the limit) fits the comment boxes: the box grows by a line or two and nothing is cut. Checked at the narrow three-box width of the primary cards.
- "Annual average in %" is set on three lines (Annual, average, in %).
