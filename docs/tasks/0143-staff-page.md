# 0143: A staff member's file page

- **Period / Focus:** 2026-12-03 (requested by the maintainer)
- **Status:** Completed
- **Priority:** High
- **Assignee:** Agent
- **Target Branch / PR:** `claude/people-pages` -> `dev`

## 1. What was asked

"I'll also need a page for staff too" (as the pupil's file page of task 0141).

## 2. Design

`/staff/[id]`, a read-only server page. Sections: details, contact, next of kin, teaching (classes and subjects), departments, sign-in account. Links: the class pages, the other branch records of the same person, and "Manage in staff list" for whoever may change the record.

**Who may open it** (everyone else gets "not found"): a superadmin; an administrator of the record's branch; the person whose own record it is (the account linked to it). A record in no branch is the superadmin's. A colleague's home address and next of kin are not shown to other staff.

**Reached from:** the staff list (Academics and Users), the top-bar search, a class page (administrators), and "My staff file" on the Account page. No new API route, no database change.

### Found while testing: "not found" was blocked by the security policy

Next.js's built-in "not found" page carries an inline `<style>`, which the content-security policy refuses. The staff file, pupil file, class page and printout all answer "not found" with it. The signed-in area now has its own page (`src/app/(app)/not-found.tsx`), with the same words whether the thing is missing or not yours to open. An address that matches no route at all still shows the built-in page (not changed here).

## 3. Verification

- [x] tsc, eslint, prettier, build, unit tests
- [x] browser: administrator, the person themself, a colleague (refused), phone width, accessibility scan

Run 2026-12-03 and released to production the same day (#396, #397, #398): unit and area API specs 2028 passed; browser specs for the screens touched, desktop and phone, passed after the "not found" fix (1716 passed in the re-run). The full browser suite was not run.
