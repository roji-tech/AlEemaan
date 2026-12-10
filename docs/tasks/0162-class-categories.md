# TASK-0162: Class categories and easy subject selection

- **Requested:** 2026-12-05, by the maintainer: "schools categorise their SSS classes into science, art, commercial, some might even have another like science and tech, and the arms offer varied subjects … categorise classes like that which will be optional, generic and not limited to SSS … make subject selection easy … some students in the same art class can still have subject differences … view in both list and grid … a beautiful, sleek UI/UX".
- **Status:** Release 1 (database) built and tested; releases 2 and 3 planned
- **Release:** database change (additive), released before the code that reads it

## 1. Today

- A class studies subjects (`SubjectOffering`). **Every arm gets the same list.**
- A subject can be optional; each pupil's choices are ticked per session (0148).
- So a school with a Science arm and an Art arm can only mark nearly everything optional and tick pupil by pupil.

## 2. What we found

From web search results on 2026-12-05; the linked documents were not read in full.

- The 2025 Nigerian senior secondary curriculum has compulsory subjects for everyone, subjects by field of study, and one trade subject, 8 to 9 subjects in all ([Federal Ministry of Education](https://education.gov.ng/wp-content/uploads/2025/09/FG-OVERHAULS-CURRICULUM-1.pdf), [NERDC](https://nerdc.gov.ng/content_manager/Basic%20and%20Senior%20Secondary%20Education%20Curriculum%20Offerings.pdf)).
- Several school software products model this as subject groups with a minimum and maximum a pupil may choose.
- Schools name their own groups, so nothing here is built in: no fixed list, no tie to SSS.

## 3. Design

### 3.1 Category

A branch keeps its own list of **categories** (Science, Art, Commercial, Science and Technology, anything): name, optional Arabic name, a colour, and optionally the fewest and most subjects a pupil in it takes.

**An arm may have one category.** A class used without arms sets it on the class. Arms without one behave exactly as today. A school that makes no category sees no change.

### 3.2 Which subjects an arm studies

Subjects stay on the class. Each class subject is for:

- **every arm** (as today), required or optional; or
- **chosen categories**, each required or optional on its own. Example: Economics required for Commercial, optional for Art, not offered to Science.

An arm studies the subjects for every arm plus those for its category. One function answers this and every screen uses it: mark entry, review figures, report cards, portal, teacher assignment, pupil file, class page.

### 3.3 Pupils who differ

Within an arm, differences are the optional subjects, as now. An Art pupil who takes a Science subject: make that subject optional for Art and tick the pupil.

Choosing is made quick:

- **Grid:** pupils down, optional subjects across; tick a whole column or row.
- **List:** one card per pupil with their subjects as switches.
- Give one pupil's choices to other pupils.
- Bring last session's choices after promotion.
- Each pupil shows their count against the category's fewest and most. It warns and does not block.

### 3.4 Report cards, portal, history

- A subject that is not for the arm's category is left off the card and the portal. It is never printed "Not offered": that stays for an optional subject the pupil did not choose.
- Marks already entered are never hidden or deleted.
- Changing an arm's category, or a subject's categories, is **refused while unpublished marks would be left outside** the arm's subjects, naming them.

### 3.5 Who

Categories, arm categories and class subjects: superadmin and branch administrators. Choosing a pupil's optional subjects: as today, including class teachers where the switch allows.

### 3.6 Data

```prisma
model ClassCategory {            // per branch; archived, never deleted
  id, branchId, name, arabicText?, colour, sortOrder, minSubjects?, maxSubjects?, archivedAt?
}
ClassArm.categoryId String?      // same branch, by composite key
model SubjectOfferingCategory {  // none for an offering = every arm
  id, branchId, offeringId, categoryId, isOptional
  @@unique([offeringId, categoryId])
}
```

Live category names are unique per branch, ignoring case. Fewest and most are checked by the database (0 to 30, fewest not above most). A link row goes with its offering when the subject is taken off the class.

### 3.7 Screens

- Academics > Classes (already list and grid): a **Categories** window; the arm form gets a Category field; arms show their category colour; filter by category.
- Class **Subjects by category** window: one row per subject, for every arm or Required / Optional / Not offered for each category. "Copy from another class". Built as the list only: a subject-by-category grid did not fit a phone and added nothing the list does not do.
- A change that makes a subject optional for an arm never takes it from anyone: pupils who took it as required stay ticked; where the arm did not study it, only pupils who already have marks are ticked.
- Arm page: **Choose pupils** opens the chooser with three views: By subject (as before), By pupil, Grid. Also opened from the mark sheet; a pupil's file still shows that one pupil's subjects.
- "Last session's choices" are each pupil's latest earlier enrolment, limited to subjects that are still optional for the arm; they are only added, never used to take a subject away.

## 4. Releases

1. **Database** (this change): the two tables and the column. Nothing reads them. Staging migrates on merge to `master`; production needs *Migrate production* on the maintainer's word.
2. **Categories:** the screens, the one subject function, the guards. Merged only after release 1 has run on production.
3. **Choosing:** the pupil grid and list, copying, carry-over, the counts.

## 5. Not included

- Rules such as "pick exactly one of these three". The per-category fewest and most cover the usual need; groups can be added on this design if a school asks.
- Fees or timetables by category.

## 6. Verification

- [x] Release 1: the migration applies to an empty database and to one with rows; the schema matches it; duplicate live names, wrong limits and unknown categories are refused; a link goes with its offering; build, unit (1733) and branch, structure and subject API tests (116) passed on 2026-12-05
- [x] Release 2: the subject function for each kind of arm; every reader; guards; permissions; other branch (unit and API tests, 2026-12-10)
- [x] Release 3: grid and list, computer and phone, both themes, axe (browser tests, 2026-12-10)
