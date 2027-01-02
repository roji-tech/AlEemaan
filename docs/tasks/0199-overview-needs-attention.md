# 0199: "Needs attention" on the overview

- **Period / Focus:** 2027-01-02 (item A1 of the feature plan, [0198](0198-features-to-add-plan.md))
- **Status:** Completed
- **Priority:** Medium
- **Assignee:** Claude (requested by the maintainer: "go ahead and build them, starting with Needs attention")
- **Target Branch / PR:** `claude/needs-attention` into `dev`
- **Started:** 2027-01-02 05:30:00 UTC
- **Ended:** 2027-01-02 11:38:38 UTC
- **Duration:** 6 h 8 min

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

A member of staff who opens the overview sees what is waiting for them, and each line opens the screen that clears it.

## 2. Context

The overview's "To do" list is about set-up only (session, classes, subjects, pupils). Everything below already has a screen; nothing told a person to go to it.

## 3. Design

A person is shown only what they may act on, only for their own branches. Every count follows the rule of the screen it opens.

| Line | Who sees it | What is counted | Opens |
| --- | --- | --- | --- |
| No register yet today | Administrator: every class with pupils in the branch. Other staff: the classes whose register they may take | Classes (arms) with pupils now and no attendance row dated today | Attendance |
| Results waiting for approval | Administrator; an approver, within their scope | Class and subject sheets with submitted results this term. Not their own unless they may approve their own; not those still waiting for a head of department | Results, Review |
| Waiting for your department review | A head of department who is not an administrator, where the branch asks for it | The sheets in the department review queue | Results, Department review |
| Approved results to publish | Administrator | Sheets with approved results this term | Results, Review |
| Guardian suggestions | Administrator | The count on the Approvals tab | Approvals |
| Email changes | Whoever may approve them | The Approvals list | Approvals |
| New subjects waiting for approval | Superadmin | Moved here from "To do", same words | Academics, Catalogue |
| Marks still to enter | Administrator: the branch. Teacher: their own subjects | Pupil marks not yet entered this term, by the arithmetic of the Results page | Results |
| Overdue invoices | Administrator | Unpaid and part-paid invoices past their due date, and the amount | Finance |

Order: today's registers, then decisions, then marks, then fees.

**A school day** (for registers) is a day the class is held (its own days, or the branch's: [0200](0200-school-days.md); Monday to Friday until chosen), inside the current term's dates and outside a recorded break. A public holiday counts only when it is recorded as a break.

**Where it lives**
- `src/lib/dashboard/attention.ts`: one read-only service. No schema change, no API route.
- `src/components/dashboard/NeedsAttention.tsx`: a server component behind `Suspense`, so the overview does not wait for the counts. Staff only. An administrator with nothing waiting is told so; anyone else with nothing is shown no section.

**Not here:** badges, notifications or an emailed summary.

## 4. Work breakdown

- [x] Service with integration tests
- [x] Section on the overview with browser tests
- [x] Docs: catalogs, `current-tasks.md`

## 5. Verification

- [x] New tests seen to fail before the code
- [x] typecheck, lint, Prettier on changed files, build
- [x] unit, integration, API, HTTPS and browser suites
- [x] axe in both themes, desktop and phone

## 6. Results (2027-01-02)

0199 and 0200 were tested together on the final code.

| Check | Result |
| --- | --- |
| New tests before the code | Failed: the overview lines against the old page; the chosen days, "classes resume", a class's days and its list against the code without them |
| typecheck, lint, Prettier on changed files, `tasks:check`, build | Pass (lint: 4 warnings that were there before) |
| Migrations against the schema | No difference |
| Unit, integration, API and HTTPS | 4,360 passed |
| Browser, desktop and phone | 1,808 passed, 106 skipped, none failed |
