# TASK-0174: No content-security-policy errors when a PDF is downloaded; the open tab of Results is in the address; the broadsheet page's branch selector works

- **Requested:** 2026-12-09, by the maintainer, after the broadsheet and card PDFs of 0173 were live: a console screenshot ("Applying inline style violates the following Content Security Policy directive 'style-src 'self' 'nonce-…''") and "I seem to always get some error logs when I download PDF"; then "under the result page, can you add each tab to query param like that of /academics page"; then, from the broadsheet's own page: "why I'm I unable to change branch here, I'm thinking it's supposed to change something in the URL".
- **Status:** built and tested locally; pull request into dev next. No migration, no schema change, no new API route.

## 1. The console errors on every PDF download

- **Cause:** html2canvas-pro draws a copy of the page and puts `<style>` elements in it (the sheet rules and the pseudo-element rules). The page's policy is `style-src 'self' 'nonce-…'` (a fresh nonce per response, `src/proxy.ts`), so every such `<style>` without the nonce was blocked and logged. The PDF still came out because the blocked rules are not needed for the page's own look, but the console showed three errors per download and the pseudo-element rules were not applied.
- **Fix:** html2canvas-pro has a `cspNonce` option and stamps it on each `<style>` it makes. `pageCspNonce()` in `src/lib/academics/pdf-export.ts` reads the nonce from a script Next stamped with it (the `nonce` property still returns it; the attribute is hidden from the page), accepts it only when it is shaped like a nonce, and hands it to the library running in the same page. Nothing is sent anywhere. The policy is NOT loosened: no `'unsafe-inline'`, no hash.
- **Not changed:** the off-screen copy of the card (0173) sets its size through the style object (CSSOM), which the policy allows.

## 2. The open tab of Results in the address

- Same as Academics: `ResultsSections` uses the shared `useTabParam` (`?tab=`): choosing a tab rewrites the address in place (`replaceState`, no reload, Back leaves the page), a reload or a link opens the same tab, a name this person has no tab for opens the first (or the tab a class page's link asked for). The keyboard (Left/Right/Home/End) moves between tabs through the same function. The other parameters (`branch`, `arm`, `subject`, `student`) are kept, `new` and `q` are dropped by the shared `withTab`, as everywhere else.
- Which tabs exist for a person is unchanged (Review for administrators and approvers, Broadsheet for those who may view it, Templates for branch administrators, School templates for a superadmin).

## 3. The branch selector on the broadsheet's own page did nothing

- **Cause:** `/results/broadsheet` gave the panel a fixed `selectedBranchId` and no `onSelectBranch`, so the panel always used the fixed branch (its own state changed, the value it showed did not).
- **Fix:** `src/components/results/BroadsheetFullPage.tsx` (client) uses the shared `useBranchSelection` like every other page: choosing a branch rewrites `?branch=`, remembers it, and loads the new branch's sessions and classes. The session, term and classes of the link belong to the branch the link named, so another branch starts from its own defaults and the address drops `session`, `period` and `arm`. (Session, term and class changes made on the page are still not written to the address; "Open full page" carries them, and a link opens on them.)

## Verification

- [x] browser (`tests/e2e/results-screens.spec.ts`, desktop and phone): the broadsheet PDF (two classes) and the report card PDF each produce NO content-security-policy console message.
- [x] browser (same file): choosing Report cards and Broadsheet rewrites the address; a reload keeps the tab; `?tab=review` opens Review; Right arrow moves the tab and the address; an unknown name opens Enter marks.
- [x] browser: on the broadsheet's own page choosing another branch rewrites `?branch=`, drops `arm`, shows that branch's classes and sheet; a reload keeps it; going back works.
- [x] the console check is proven to catch the error: a negative control (the nonce hidden from the export code, the old behaviour) makes the same broadsheet download log "Refused to apply inline style because it violates the following Content Security Policy directive: 'style-src 'self' 'nonce-…''"; with the nonce there is none. A deliberate inline style attribute is also caught by the project's own guard in `tests/support/fixtures.ts`.
- [x] unit: `pickTab` / `withTab` (task 0100) unchanged and still pass.
