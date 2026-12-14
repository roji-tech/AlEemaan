# 0183 and 0184: "Show each CA" on report cards, and earlier report card looks

- **Status:** Completed (in review)
- **Requested:** 2026-12-11, by the maintainer: "build 'Show each CA' for report cards" and "apply fix 'Earlier report card designs' too".
- **Target branch:** `claude/show-each-ca`
- **Database:** no migration for either.

## 1. TASK-0183: Show each CA

### 1.1 What exists today

Every card (the four school cards, the plain DEFAULT and LEGACY card, the portal, the printed and downloaded copies) has one **CA score** column that holds the sum of the CAs. The parts of a result (each CA's name, maximum and score) are stored on the result (`componentScores`) and reach the card data as `subjects[].parts`, but nothing draws them. An assessment scheme has 1 to 10 CAs.

### 1.2 Design

- A new layout option `eachCa`, in the same place and with the same rule as `classArm` and `verifyLinks`: shown only when exactly `true`, so silence hides it, no stored data changes and every existing card is drawn as before. A published term keeps its look because the snapshot already stores the layout options.
- With it on, the single CA column is replaced by one column per CA, named as the scheme names them. The Exam, Total and every later column are unchanged. The TOTAL row sums each CA column.
- Columns come from the pupil's subjects: the CA names in order of first appearance, matched by name ignoring case. A subject that has no such part shows a dash. If no subject carries parts (a preview, or old data) the single CA column is drawn.
- Width: up to 4 CAs use the usual type; from 5 the part columns use smaller type and tighter cells, on screen and in print. Up to 10 stay inside the sheet (on screen the table scrolls sideways, as it already can).
- Where: `TemplateReportCard`, `ReportCard` (plain), and the downloadable HTML (`report-card-export`). The Arabic sheets are separate printed designs and are not changed.
- Where it is switched on: the template form (Results > Templates), the school-wide template form, and the branch layout panel. The schema of each accepts the key.
- Preview: a template preview shows the column headings with empty cells (the sample card carries the scheme's CA names).
- Rules live in `src/lib/results/each-ca.ts` (pure, no database) so the three drawings cannot disagree.

### 1.3 Not changed

Marks entry, totals, grades, positions, the stored results and the scheme.

## 2. TASK-0184: Earlier report card looks

### 2.1 What exists today

A published class and term keeps the look it was published with (task 0127). Every saved change to a template's look already writes an audit row (`RESULT_TEMPLATE_UPDATED`, target type `ResultTemplate`) with the look before and the look after, so no new storage is needed. There is no screen to read them or go back.

### 2.2 Design

- Results > Templates, on each template's menu: **Earlier looks**. A window lists the looks the template had before, newest first: when it was replaced, by whom, and the look in words (the card, and which switches were on). The look it has now is shown at the top. A look equal to the present one is not listed; a look that appears twice is listed once.
- **Use this look** sends the look through the existing change of a template (`PATCH /api/v1/results/templates/[id]`). So the same rules apply as for any change: an administrator of the branch, and where a superadmin has put layout changes behind approval the change is held and asks for a reason. Nothing new is written by a new path.
- New read route `GET /api/v1/results/templates/[id]/looks` (administrators of the template's branch; another branch's template is a 404).
- Only the look (the card and its switches) is restored, not the trait lists, scheme or grade scale. Cards already published keep their own look.
- Limits, said on the screen: only changes saved from now on this way, and earlier ones the audit log holds, are listed; a school-wide template pushed to a branch is not recorded per branch.

## 3. Verification

- [x] Type check, lint, format, build
- [x] Unit: each-ca rules, layout option merge, preview sample, earlier-looks rules (52 passed with the neighbouring template specs)
- [x] API: looks route (list, restore through PATCH, other branch 404, role) and the neighbouring template, approval and report card specs (67 passed)
- [x] Browser, desktop and phone: switch on, card columns, earlier looks and restore, accessibility, and the neighbouring card and template files (71 passed, 2 failed in my new file for a wrong layout name in the test; corrected and re-run, 5 passed)
- Not run: the rest of the browser suite. The Arabic sheets do not change.

## 4. Also changed

The template form's note said a look change also shows on earlier terms. Since task 0127 a published term keeps its look, so the note now says that.
