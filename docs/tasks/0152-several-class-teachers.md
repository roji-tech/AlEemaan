# TASK-0152: Several class teachers for a class

- **Requested:** 2026-12-03, by the maintainer.
- **Status:** Built; released 2026-12-04 (release 2).
- **Release:** database in release 1, feature in release 2

## Today

An arm has one class teacher: the column `ClassArm.classTeacherId`.

## Design

**Data.** One new table, nothing moved:

- `ClassArm.classTeacherId` stays and means the class teacher **who signs the report cards**.
- `ClassArmCoTeacher` (arm × staff record) holds the **other** class teachers.

So nothing has to be copied, and the live app keeps working while the database change goes out.

**Rights.** Every class teacher of an arm may do the same things: see its pupils, correct and add pupils, choose optional subjects, add subjects, enter marks while that switch is on, take attendance, rate traits.

**Report cards** have one class teacher signature: the signing one. With none chosen, the card has no class teacher signature.

**Screens.** Academics, Classes: tick the class teachers and pick who signs. Class page, attendance permissions and staff pages name all of them.

**Staff changes.** Moving a staff member to another branch ends their class teacher places here. A staff record that holds one cannot be deleted (archive instead), as now.

**API.** `PUT /api/v1/academics/arms/[id]/class-teachers` `{ branchId, staffRecordIds, signerStaffRecordId }`, administrators only. The existing `PATCH …/class-teacher` keeps setting the signing class teacher.

## Verification

- [x] API: a second class teacher adds a pupil, reads the register list and fills report attendance; not after removal; another branch's person refused
- [ ] No test of its own: the report card signature follows the signing teacher only (the existing signature tests pass)
- [x] Move and delete of a staff member
- [x] Browser, `tsc`, lint, format, build, migration check
