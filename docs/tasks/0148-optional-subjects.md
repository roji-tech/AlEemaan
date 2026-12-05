# TASK-0148: Optional subjects (who takes which subject)

- **Requested:** 2026-12-03, by the maintainer.
- **Status:** Built. Approved 2026-12-03 ("go with your assumptions"). Database released in release 1, feature in release 2 (2026-12-04). The portal part (release 3) is [0159](0159-portal-optional-coursework.md), live 2026-12-05.
- **Priority:** High
- **Assignee:** Agent
- **Target branch:** `claude/optional-subjects`

## 1. Objective

Some subjects are optional. A pupil who does not take a subject is not listed for it, and it is either left off their report card or printed as **Not offered**. Nothing changes for a school until it marks a subject optional.

## 2. What was asked

| # | Request or decision | State |
|---|---|---|
| 1 | A yes/no on a subject: required or optional | Asked for |
| 2 | Record who takes an optional subject, as a many-to-many | Agreed |
| 3 | Report card: left off by default; superadmin or admin can print "Not offered" | Decided |
| 4 | Superadmins and admins choose who takes a subject; class teachers for their own class, behind a switch that is on by default; the superadmin can turn it off | Decided |
| 5 | School administrators can reach the settings too | Confirmed |
| 6 | Past report cards stay as they were | Asked for (4.5) |
| 7 | Portal: hide homework, quizzes and notes from pupils who do not take the subject | Later (release 3), by the assumption |

## 3. How it works today

- A class studies subjects through `SubjectOffering` (class × subject). Every arm and every pupil of the class gets the same list.
- The mark sheet lists the whole arm. A blank row saves no result.
- The report card is built from results only, so a blank subject is already left off and does not count in the average.
- Nothing records that a pupil does not take a subject. Progress counts treat them as missing.

## 4. Design

### 4.1 Data

One column and one unique key on existing tables, and two new tables. `Result` is not changed.

```prisma
model SubjectOffering {
  isOptional Boolean @default(false) // existing rows stay required
}

model StudentEnrollment {
  @@unique([branchId, id]) // so a choice can point here with its school
}

/// An optional subject a pupil takes, for one session (the enrolment's). The many-to-many.
model EnrollmentOptionalSubject {
  id           String   @id @default(cuid())
  branchId     String
  enrollmentId String
  subjectId    String
  byUserId     String
  createdAt    DateTime @default(now())

  branch     Branch            @relation(fields: [branchId], references: [id], onDelete: Cascade)
  enrollment StudentEnrollment @relation(fields: [branchId, enrollmentId], references: [branchId, id], onDelete: Cascade)
  subject    Subject           @relation(fields: [branchId, subjectId], references: [branchId, id], onDelete: NoAction)

  @@unique([enrollmentId, subjectId])
  @@index([branchId, subjectId])
}

/// "This pupil was not offered this subject that term", written when the subject's results are published.
model ReportNotOffered {
  id         String   @id @default(cuid())
  branchId   String
  studentId  String
  periodId   String
  subjectId  String
  classArmId String
  createdAt  DateTime @default(now())

  branch   Branch         @relation(fields: [branchId], references: [id], onDelete: Cascade)
  student  StudentRecord  @relation(fields: [branchId, studentId], references: [branchId, id], onDelete: Cascade)
  period   AcademicPeriod @relation(fields: [branchId, periodId], references: [branchId, id], onDelete: Cascade)
  subject  Subject        @relation(fields: [branchId, subjectId], references: [branchId, id], onDelete: NoAction)
  classArm ClassArm       @relation(fields: [branchId, classArmId], references: [branchId, id], onDelete: Cascade)

  @@unique([studentId, periodId, subjectId])
  @@index([branchId, periodId, classArmId, subjectId])
}
```

(The matching list fields on the other models are left out here.)

Checked on a scratch copy of the schema: it passes `prisma validate`, and the SQL it produces only adds things (one column, two tables, one unique index on `StudentEnrollment`).

**The rule:** a pupil takes a subject if their class studies it as **required**, or it is **optional** and chosen on their enrolment for that session.

Rejected: a list of IDs in a column (the database cannot check it), and `["*"]` for "all" (it stops working at the first exception).

### 4.2 Who may do what

| Action | Superadmin, school admin | Class teacher (own arm) | Subject teacher |
|---|---|---|---|
| Mark a class's subject optional or required (affects every arm) | Yes | No | No |
| Choose who takes an optional subject | Yes | Yes, while the switch is on | No |
| See who takes it | Yes | Yes | On their mark sheet |
| Change the two settings | Yes | No | No |

Pupils and guardians can change nothing.

### 4.3 Settings (per school, in `SettingValue`, changes in `SettingAudit`)

| Setting | Key | Default | Superadmin | School admin |
|---|---|---|---|---|
| Class teachers choose who takes optional subjects | `classTeacher.chooseSubjects` | On | Settings → Staff access | Academics → Staff → Staff access |
| Print "Not offered" on report cards | `report.showNotOffered` | Off | Settings, a "Report card options" box beside the signatures | Results → Templates |

### 4.4 Screens

- **Academics → Classes → subjects of a class:** Required or Optional per subject. Switching to Optional asks how to start: **tick every pupil** (then untick the few) or **only pupils who already have marks**. Pupils with marks this session are always ticked. The answer only adds ticks: choices already there are kept, and the dialog says how many. Each arm gets a link to its class page.
- **Class page:** an "Optional subjects" section: "French: 5 of 40 pupils", **Choose pupils** (search, tick all, clear).
- **Mark sheet:** an optional subject lists only its pupils, says how many do not take it, and offers **Choose pupils** to those allowed. A subject teacher is told to ask the class teacher or an administrator if someone is missing. With nobody chosen it says so.
- **Pupil page:** the subjects the pupil takes; their optional ones can be edited by those allowed (a new pupil needs this). The A4 profile print lists them too, since it carries the same content as the page.

### 4.5 Behaviour

**Marks**
- An optional subject lists the pupils who chose it, plus anyone with a mark in it that term, so no mark is ever hidden.
- The server refuses a new mark for anyone else, naming the pupil.
- Progress counts expect only the pupils who take the subject. With none chosen it shows "No pupils chosen" and is not counted as complete.

**Choosing pupils**
- Active session only; past sessions are read-only.
- Pupils are added and removed one link at a time (never "replace the list"), so two people saving do not undo each other. Audited.
- A pupil cannot be removed while they have an unpublished mark in the subject this session. Published marks do not block it and stay on their cards. The refusal says what to do and who can: a class teacher may not be allowed to clear the mark themselves, and a submitted one must be sent back.
- The server checks the pupil is in that arm, the subject is optional for that class, and everything is one school's.

**Report card**
- A mark always shows.
- "Not offered" lines come only from `ReportNotOffered`, show only while the setting is on, sit after the marked subjects, and count in nothing (total, average, position, number of subjects). Earlier terms' scores are not printed on such a line.
- All places: the standard card (also the portal's), the template card, the Arabic sheet and the HTML download.

**History**
- At the first publish of an **optional** subject's results for an arm and term, in the same transaction: one row for each pupil of the arm who does not take it and has no mark in it. Pupils are those enrolled there that session, whatever the enrolment's status now except withdrawn.
- Changing choices or the Required/Optional switch later does not change published cards.
- A line is hidden while the pupil has a mark of any status in that subject for the term. Nothing is deleted for this, so clearing a mark entered by mistake brings the line back.
- When unlocking leaves nothing of that subject published for the arm and term, the rows go, and the next publish writes them again. **This is how a wrong line is corrected.**
- A preview (unpublished) card works the lines out from today's choices, for subjects that have marks in the arm that term.
- Subject names, subject order and school details on old cards follow today's values, as now. So does the "Not offered" setting itself.

**Changes over time**
- A new pupil takes no optional subject until chosen. A new session starts with none chosen.
- A pupil who changes class keeps their choices; they matter only where the new class has that subject as optional.
- Optional → Required: choices are kept and unused.
- A subject removed from a class loses its Optional mark; added again it is Required. A subject a class teacher adds is Required.

### 4.6 API

- `GET`/`PUT /api/v1/academics/arms/[id]/optional-subjects`: the arm's optional subjects and pupils; add and remove choices.
- `GET`/`PUT /api/v1/academics/class-groups/[id]/optional-subjects` (PUT `{ subjectId, optional, startWith }`), administrators.
- `GET`/`PUT /api/v1/settings/report-card-options` `{ branchId, showNotOffered }`.
- `staff-permissions` also takes `classTeacherChooseSubjects`.

As built, differences from the screens above: Required or Optional is set from a class's **Optional subjects** action on Academics, Classes (its own window, so the subject list's Save is untouched).

## 5. Review: gaps found and how the design closes them

| # | Gap | Closed by |
|---|---|---|
| 1 | Deciding "Not offered" from the pupil's current choices would let a change in term 3 rewrite the term 1 card | Rows written at publish (`ReportNotOffered`) |
| 2 | The earlier idea of a flag on `Result` would not be protected by the database rule that freezes published results | `Result` is not changed |
| 3 | Prisma's hidden many-to-many table cannot enforce "same school" (the links to subjects here do) and keeps no who or when | A named join table |
| 4 | A new column on a table the live app already reads can break pages between deploying and migrating. The production migration runs only from `prod`, that is after the code is there (the workflow's own header says to run it before, which its rule prevents) | Two releases (section 8) |
| 5 | The mark roster lists only active enrolments, so publishing after promotion would record nothing | Rows are computed from that session's enrolments |
| 6 | Switching to Optional would empty every arm's mark sheet | The "how to start" question |
| 7 | Removing a pupil with unfinished marks would strand them | Blocked |
| 8 | Overview, My class and Results counts assume everyone takes everything | Count the takers per arm and subject |
| 9 | A pupil who takes the subject after all must not show both a mark and a line, or lose the line for good over a mistake | Hide the line while a mark exists; delete nothing |
| 10 | The "delete a branch" safeguard counts new tables | Give them readable names; they rightly block |
| 11 | A refused removal could leave a class teacher stuck | The message says who can clear the mark |
| 12 | Subjects on the pupil page would be missing from its A4 print | Print them too |
| 13 | Switching to Optional again could wipe earlier choices | The switch only adds, never removes |

## 6. Limits (not solved here)

- One pupil cannot be excused from a required subject: mark it optional for the class and tick everyone else.
- Choices are per session, not per term. A pupil who joins in term 2 appears blank on the term 1 sheet.
- Required or Optional is per class, so streams cannot differ.
- Class position compares averages even when pupils take different subjects, as now.
- Two optional subjects at the same time cannot both be timetabled (one lesson per arm at a time).
- Subject teachers can still open every pupil of the arm (access rules unchanged).
- No import of choices and no "copy last session".
- Set choices **before** publishing. A subject made optional after its results are published gets no lines unless they are unlocked and published again. A pupil who joins after the first publish gets none for that term.
- If nobody in an arm takes a subject, that arm's cards say nothing about it.
- Unlocking all of a subject's results for an arm works the lines out again from the choices and the switch as they are then.

## 7. Questions, answered 2026-12-03

The maintainer: "go with your assumptions".

| # | Question | Answer |
|---|---|---|
| 1 | Portal coursework: now or later? Practice questions are not linked to subject records and would not be filtered either way | Later (release 3) |
| 2 | May a school admin change the class teacher switch too? | Yes, both |
| 3 | Arabic for "Not offered" on Arabic sheets | **غير مسجل** (the maintainer gave لم يُؤخذ or غير مسجل for a pupil who did not offer the subject; the second is used) |
| 4 | Should signatures wait until every subject a pupil takes is published? | No change |
| 5 | Who may mark a class's subject Required or Optional? | Administrators only |
| 6 | May subject teachers choose pupils? | No |

"Class teacher" here means every class teacher of the arm (TASK-0152).

## 8. Work breakdown

**Release 1: database only** (one migration, shared with TASK-0152 and TASK-0153)
- [x] Migration and schema; `isOptional` marked `@ignore` so the app does not read it yet
- [x] Readable names for the new tables in the branch safeguard
- [x] dev → master → prod; **production migration only on the maintainer's word** (#407, #408; run 47231752170)

**Release 2: the feature**
- [x] The rule, the choices API, the permission and its switch
- [x] Required/Optional on class subjects, the chooser, pupil page, mark sheet
- [x] Progress counts (built; no test of its own)
- [x] Rows at publish and unlock; card designs and download; report card setting
- [x] Tests and docs

**Release 3: portal** ([0159](0159-portal-optional-coursework.md))
- [x] Assignments, quizzes and materials filtered; submit and attempt refused

## 9. Verification

- [ ] Unit tests for the rule
- [x] API: administrator, class teacher, subject teacher, another school's administrator, switch off; refused marks; blocked removal
- [ ] Not tested: another arm's class teacher, progress counts
- [x] History: publish, change choices, the card is unchanged; unlock and publish again
- [x] A school with no optional subject behaves exactly as before (the existing unit and affected API tests pass)
- [x] Preview card (browser) and the download (unit)
- [ ] Not looked at: every card design one by one, A4 print
- [x] Browser, computer and phone
- [x] `tsc`, lint, format, build, migration check
