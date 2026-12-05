# TASK-0159: The portal and an optional subject a pupil does not take

- **Requested:** 2026-12-05, by the maintainer (release 3 of [0148](0148-optional-subjects.md)). Added the same day: "the fix should be based on admin settings like that on the result".
- **Status:** Live 2026-12-05 (#425 into master, #426 into prod)
- **Release:** no database change

## The rule

The same rule as everywhere else (0148): a pupil takes a subject unless their class studies it as **optional** and it is **not chosen** on their enrolment for that session.

For a subject the pupil does not take, in the pupil and guardian portal, **whatever the setting**:

- its assignments, quizzes and study materials are not listed, whether set for the arm, the class or the whole branch;
- handing in an assignment and answering a quiz are refused, with the same "not available to this pupil" answer as for another class's work.

Nothing is deleted. Work already handed in or answered is kept and shows again if the pupil is ticked for the subject.

## The setting

Per branch, like the report card one, and beside it ("Optional subjects a pupil does not take"): superadmin on Settings, school administrator on Branch settings or Results > Templates. Audited.

| Switch | Key | Off (default) | On |
|---|---|---|---|
| Print "Not offered" on report cards (existing) | `report.showNotOffered` | left off the card | named as "Not offered" |
| Name them as "Not offered" on the student and parent portal (new) | `portal.showNotOffered` | not mentioned | the coursework page names the subjects as "Not offered" |

The two switches are separate, so a school can have one without the other.

`GET`/`PUT /api/v1/settings/portal-optional-subjects` `{ branchId, showNotOffered }`, the same roles as the report card options.

## Not covered

- Practice questions and question-bank practice: their subject is typed text, not a link to the school's subjects.
- A sign-in account with a Student or Parent role (not the portal) is not tied to a pupil record, so it sees the branch's published work as before.

## Verification

- [x] API: the list, hand-in and quiz, for a pupil who takes the subject, one who does not, and a required subject
- [x] API: the setting off and on; who may change it
- [x] Browser, computer and phone: the switch and the portal line
- [x] `tsc`, lint, format, build

Run on 2026-12-05: `tsc`, lint, build, format of the changed files, all unit tests (1730 passed). Related API specs: 140 tests, one failing on a mistake in the test; related browser specs on computer (46) and phone (17), two failing on mistakes in the tests. Fixed and rerun with the neighbouring specs: API 31, computer 19, phone 7, all passed. Not run: the whole API and browser suites.
