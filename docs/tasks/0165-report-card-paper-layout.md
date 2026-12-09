# TASK-0165: The four report cards drawn like the school's paper ones

- **Built:** 2026-12-09, by the maintainer (commit 1e8082c6, "Report Card improvement"), following photos of the school's paper cards. This note was written afterwards from the maintainer's description of the change and the code.
- **Status:** Live (merged straight into `master` and `prod` on 2026-12-09). **The maintainer was not satisfied with it and wanted the formal colour back: redrawn in [0166](0166-report-card-redesign.md).** The faults found when it was finally looked at are listed there (rows cut off on screen, sideways headings cut off, uneven trait tables).
- **Release:** no database change
- **Not checked by the maintainer's own words:** nobody has yet looked at a card in a browser or printed one with this change. `tsc` and Prettier were clean.

## What changed

The four cards (pre-school, basic, junior secondary, senior secondary) in `src/components/results/TemplateReportCard.tsx` are redrawn:

- **Look:** the green band and tints are gone. Black and grey ink, thin black rules, and a dark bar for the address on junior and senior.
- **Header:**
  - The logo has the motto under it.
  - Pre-school and basic show "AL-EEMAN" large beside the rest of the name (split from the saved full name).
  - Junior and senior show one name line with the address in the dark bar.
  - "Report card" and the level line ("Basic class (Grade 1-6)" and so on) sit under it, with Term and Session on the right.
- **Pupil block:** Name across the full width, then Date of birth and Sex, Class and No in class, Position and Times absent.
- **Subjects table:** the number headings are turned sideways, as on paper.
- **Skills and character:** pre-school and basic have a 5-4-3-2-1 grid with a ✓ at the pupil's rating; junior and senior have Rating and Sign columns.
- **One page:** on screen the card is an A4-shaped page. Printed, it is exactly **273 mm** tall, and the subjects table stretches to use spare room or shrinks when there are many subjects. **Anything beyond the page is cut off when printed**, so a class with many more subjects than the photos show would lose its bottom rows.
- The Remark column still prints the grade wording; Signature stays blank (as chosen).
- `CardsPanel.tsx`: the off-screen box used for the PDF is 198.5 rem wide (794 px) with the same Tailwind form.

## Not done

- The **portal Download** still gives the old HTML file. Using the staff PDF there means changing `PortalResultsTab.tsx` and `report-card-export.ts` and its unit test.
- The generic `ReportCard.tsx` (used where a class has no template) is unchanged.
- The **Attendance** block keeps its old table, not the paper's boxed layout.

## Still to check by eye

Open one card of each level, in print preview and with the PDF button, and check that each fits one page, including a class with many subjects.

## Verification

Run by me on 2026-12-09, on the merged `dev` (1e8082c6), to document 0163 to 0165. One run covers all three.

| Step | Result |
|---|---|
| `tsc`, lint, build | pass |
| Unit tests (1736) | 1735 pass, **1 fails**: `broadsheet-rules.spec.ts` still expects a remark limit of 200 characters; the code (and the screen counter) use **120**. The test is out of date, not the code. Fixed in [0166](0166-report-card-redesign.md). |
| API: broadsheet, report card, class teacher tools (22) | 21 pass, **1 fails**: `broadsheet.spec.ts` expects the pupil's name "Amina Yusuf" but the test world gives that pupil a random surname ending. Out-of-date test. Fixed in 0166. |
| Browser (desktop): `results-screens.spec.ts` (9) | pass |

Not run in this pass: the phone run, the PDF and the print of the cards (nothing had been looked at in a browser; 0166 does that), and the older `report-card-traits.spec.ts`, which expects the header band to be green (it was grey in 0165; it is green again in 0166).
