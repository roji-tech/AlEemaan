# 0200: Branches and classes choose their school days

- **Period / Focus:** 2027-01-02 (follows [0199](0199-overview-needs-attention.md))
- **Status:** Completed
- **Priority:** Medium
- **Assignee:** Claude (requested by the maintainer: "we should be able to choose the days"; asked whether classes of one branch keep different days: "Yes, sometimes")
- **Target Branch / PR:** `claude/needs-attention` into `dev`, with 0199
- **Started:** 2027-01-02 05:55:00 UTC
- **Ended:** 2027-01-02 11:38:38 UTC
- **Duration:** 5 h 43 min

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

A branch says which days of the week it holds classes, a class that differs (a weekend class beside weekday ones) says its own, and the app stops assuming Monday to Friday.

## 2. Context

Three places assumed Monday to Friday: the register line of "Needs attention" (0199), the "Classes resume on" date of a break announcement (0098), and the timetable (the grid's columns and the days offered for "same period, several days"). A branch that holds weekend classes was told nothing about a missing Saturday register and could not schedule Saturday lessons several days at once.

## 3. Design

- **Per branch.** Days are numbered as the timetable numbers them: 1 Monday to 7 Sunday. Default Monday to Friday, so nothing changes for a branch that does nothing. At least one day.
- **Stored** as one `SettingValue` row (scope `BRANCH`, key `calendar.schoolDays`), audited in `SettingAudit`. A missing or damaged value reads as Monday to Friday.
- **A class of its own.** A class may keep its own days; all its arms follow them. Stored on the class (`ClassGroup.schoolDays`, empty = the branch's days): one additive migration. Set on Academics, Classes, from the class's menu; the card names the days when they differ. Saved with the class update, audited with it.
- **Who:** administrators of the branch (and superadmins) change it; any staff of the branch may read it.
- **Where:** Academics, Sessions tab, beside the terms and breaks: "Classes are held Monday to Friday." with a Change button. Findable from the search.
- **What follows it:**
  - the register line: each class is asked on its own days;
  - the timetable: filtered to one class, that class's days; showing all, every day any class is held. Any day that already has a lesson keeps its column, so nothing is hidden. The several-days dialog offers the chosen class's days; the one-lesson form still offers every day;
  - the "Classes resume on" date (and the day the announcement stops showing): the **branch's** days, since one message goes to everyone.

**Not here:** different days for the arms of one class (make the weekend group its own class); public holidays (record them as breaks); the programme progress sheets keep their own week.

## 4. Work breakdown

- [x] Rules, setting and route, with unit and API tests
- [x] A class's own days: migration, class update, Classes tab
- [x] Sessions tab, search entry
- [x] Register line, break announcement, timetable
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
