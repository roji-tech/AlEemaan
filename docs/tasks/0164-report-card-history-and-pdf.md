# TASK-0164: Report card edit history, PDF downloads, a class PDF

- **Built:** 2026-12-08, by the maintainer (commits da090717, 1298c785, 6c0014b7). This note was written afterwards, on 2026-12-09, from the code.
- **Status:** Live (#435 into master and #436 into prod; #437 and #438 for the PDF fix, all 2026-12-08; the 120-character limit by a direct merge of the branches on 2026-12-08 and 2026-12-09)
- **Release:** no database change. New packages: `jspdf` and `html2canvas-pro`.

## What it does

### Edit history

A **History** button beside a report card lists the last 60 edits to that pupil's **remarks, trait ratings and attendance** for the term: what kind of edit, who made it and when ("Saved teacher's remark", "Updated 3 trait ratings", "Updated report card attendance"). It reads the audit log. It says that an edit happened; it does **not** keep the earlier text, so it is a log, not a copy of each version.

Who: staff who may read that pupil's results (administrators, teachers, non-teaching staff within their access); anyone else gets "not found".

### Print and PDF

- **Print this report card** names the file after the pupil (`ReportCard_<pupil>_<class>_<term>_<session>`), and the page prints on **white**.
- **Download report card** now gives an **A4 PDF** instead of the old HTML file. It is made in the browser (`html2canvas-pro` to draw, `jspdf` to write; the first try with `html2canvas` was replaced because it does not read the page's modern colours, #437). The card is a **picture** in the PDF, so its text can't be selected or searched. A card taller than a page is cut across pages.
- The **portal's** Download is **not** changed: it still gives the old HTML file ([0165](0165-report-card-paper-layout.md)).

### A class in one PDF

**Download class PDF**, above the card, opens a window to pick pupils (search by name or admission number, Select all, Clear), then **Download selected** or **Download all**. One PDF, a card per page. File name: `ClassReportCards_<class>_<term>_<session>.pdf` (`FilteredReportCards_…` for a selection).

- Who: an administrator for any arm; a class teacher for their own arm while the switch **"Class teachers download report cards for their whole class in one PDF"** (`classTeacher.bulkDownloadCards`) is on (**on by default**).
- "Preview" (cards with results not published yet) is for administrators only.
- `GET /api/v1/academics/arms/[id]/report-cards?periodId=&preview=&studentIds=` returns the cards.

### Remark length

The longest remark is **120 characters** (500 before this work, 200 in 0163). The boxes show a counter.

## Found while writing this note

- **`CardsPanel.tsx` has the same effect twice** (the one that makes the class PDF, in `src/components/results/CardsPanel.tsx`, two identical blocks). Both run when a class PDF is asked for, so the PDF is probably built and saved **twice**. **Fixed in [0166](0166-report-card-redesign.md)**: one block removed, and a browser test counts the downloads.
- A class PDF builds every card in the page first, so a big class on a phone may be slow or run out of memory. Not tried.

## Verification

See the run recorded in [0165](0165-report-card-paper-layout.md).
