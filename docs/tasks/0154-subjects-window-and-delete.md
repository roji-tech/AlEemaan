# TASK-0154: Saving a class's subjects, the subjects window, and deleting a subject

- **Requested:** 2026-12-04, by the maintainer (with a photo of the error on a phone).
- **Status:** In progress
- **Release:** no database change

## The error: "Some of those subjects do not exist in this branch (or are archived)"

A subject archived **after** a class took it stayed on the class. The class list sent it to the screen, the window had no tick box for it (it lists live subjects only), and every save sent it back and was refused. The class could not be changed at all.

**Fix:** the class list holds live subjects only, and a save never removes an archived one. Restoring the subject brings it back to the class. Naming an archived subject in a save is still refused.

**Workaround on a version without the fix:** restore the archived subject, untick it in that class, save, archive it again.

## The subjects window

- A search box (name, code, Arabic name). What is ticked stays ticked while searching.
- The class's own subjects are listed first ("This class studies"), then "Other subjects". The order is set when the window opens and does not change while ticking.
- The title and Close stay put while a long window scrolls. This is in the shared `Dialog`, so **every** window does it.
- A click outside closes this window **only while nothing has been changed** (`closeOnOutside`). The rule of task 0117 is kept: other windows with a form do not close on an outside click.

## Deleting a subject

`DELETE /api/v1/academics/subjects/[id]`, administrators of its branch. For good, archived or not, when **no class studies it** and nothing is recorded under it.

Refused (409, naming what) while it has: a class, marks, "Not offered" lines on report cards, teachers assigned, timetable slots, assignments, learning materials, quizzes, or a marks structure of its own. Two of these would otherwise be removed or widened silently by the database (timetable slots cascade; a scheme's subject scope is set to null).

Optional-subject ticks left from a class that no longer studies it go with it: no screen can reach them. Audited `SUBJECT_DELETED`.

On screen: **Delete** in a subject's menu when no class studies it, and beside **Restore** in the archived list. Both ask first.

## The archived list

Each archived subject says how many classes it is still on and names them ("On 2 classes: Basic 1, Basic 2"), or "On no class". **Delete** is offered only for one on no class.

**Pressing a subject** (its row, or its name in the archived list) opens a window of the classes that study it, with a link to each arm's class page for administrators.

## Verification

- [ ] API: the error reproduced and fixed; delete allowed and refused, each role, another branch
- [ ] Browser: search, header in reach, outside click, delete both ways, axe
- [ ] `tsc`, lint, format, build
