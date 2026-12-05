# TASK-0157: New branch subjects are approved into the catalogue

- **Requested:** 2026-12-04, by the maintainer: "automatically add newly added subject in any branch to the catalogue", "then an approval will be required from the superadmin", "upon approval, the superadmins adds the subject code and the code is linked to the subject on the branch it was added automatically".
- **Status:** Live 2026-12-05 (#425 into master, #426 into prod)
- **Release:** no database change

## What happens

1. A branch adds a subject as before. It works in that branch **at once**; nothing waits.
2. If the catalogue has no subject of that name, it appears for the superadmin under **Academics > Subject catalogue > Waiting for approval**, with the branches that have it. The superadmin's Overview also lists it under "To do".
3. **Approve:** the superadmin gives the **subject code** (required; the branch's own code is filled in if it has one). The catalogue gets the subject, every branch subject of that name is linked to it, and each takes the code. Where a branch already uses that code on **another** subject, that branch keeps its old code and the superadmin is told which.
4. **Reject:** the name goes to the catalogue's **archived** subjects and is not asked about again. The branches keep their subject, unchanged. Restoring it there later puts it into the catalogue.

## What is waiting

A live branch subject that is linked to no catalogue entry and whose name matches none, live or archived (capitals and end spaces ignored). Branches with the same name are one item. This is worked out when asked, so nothing new is stored, and **subjects already in the branches today are included**.

Not waiting: subjects taken from the catalogue, subjects whose name the catalogue already has, archived subjects.

## Requests (superadmin only)

- `GET /api/v1/subject-catalog/pending`
- `POST /api/v1/subject-catalog/pending/approve { name, code }`: 404 when nothing waits under the name; 409 when the catalogue already has the name or the code.
- `POST /api/v1/subject-catalog/pending/reject { name }`: the same 404 and 409.

The group is worked out again inside the same transaction, so the screen never says which rows change. Audited: `SUBJECT_CATALOG_APPROVED` or `SUBJECT_CATALOG_REJECTED`, and `SUBJECT_UPDATED` for each branch subject linked.

## Left out

No bell notification or e-mail for this: the Overview "To do" line and the count in the catalogue are the notice.

## Verification

- [x] Unit: what is waiting and how it is grouped
- [x] API: each role; approve (link, code, a branch that holds the code); reject; refusals
- [x] Browser, computer and phone: approve, reject, axe
- [x] `tsc`, lint, format, build

Run on 2026-12-04: `tsc`, build, all unit tests (1727 passed), catalogue and academic-structure API tests (26 passed), browser: catalogue, Overview and search on computer (21 passed), catalogue and Overview on phone (10 passed), lint and format on the changed files. Screens looked at: computer and phone. Not run: the whole API and browser suites.

**Expect a long list the first time** where the branches have subjects the catalogue has never had.
