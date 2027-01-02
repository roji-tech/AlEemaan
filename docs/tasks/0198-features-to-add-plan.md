# 0198: Features to add (plan)

- **Status:** In progress: A1 is built (0199, with school days, 0200). The maintainer chooses the order. Everything is listed; section 7 is for later, not ruled out.
- **Requested:** 2027-01-01 ("fix our problems first, then plan the missing features"; the fixes are task 0197).
- **Audience:** the maintainer.

**Sizes** are relative: Small is one screen or one rule; Medium is a few screens with a table or two; Large is a module that gets its own design document first.

## 1. Order

| Phase | What | Size | Why this order | Needs from the maintainer |
| --- | --- | --- | --- | --- |
| **A** | Six quick gains: "needs attention" on the overview, sign in again without losing work, latest result on the family overview, blank sheets to print, timetable print, a message when results are published | Small to Medium each | Mostly built on data that exists; no money moves | Message provider keys, for A6 only |
| **A+** | Online tests: score transfer to the mark sheet (A7) and question import from a file (A8), straight after the quick gains (maintainer, 2027-01-02) | Small to Medium each | Saves teachers retyping | — |
| **B** | Families pay fees online | Medium | The server side of payments exists; money arrives faster | Live Paystack keys; decision D1 |
| **C** | Reports for the head teacher | Medium | The data is already in the results and registers | — |
| **D** | Results: absence marks, richer promotion rules, mid-term report, more on the report card | Medium | Touches stored results, so after the simpler work | Decision D2 |
| **E** | Larger modules, one at a time, each designed first: admissions; staff attendance, leave and payroll; expenses and budget; ID cards; gate pass; early years records; website editor | Large | Each is a product decision | Decision D3 |

Each item below ships on its own: design confirmed, tests seen to fail first, desktop and phone, both themes.

## 2. Phase A: quick gains

### A1. "Needs attention" on the overview (Small to Medium)
- **Today:** the overview's list of things to do checks set-up only (session, classes, subjects, pupils).
- **Add,** for the person's own reach: marks not yet entered this term (already counted for teachers); arms with no register today; things waiting for their decision (results, guardian suggestions, e-mail changes, catalogue subjects); overdue invoices.
- **Design:** one read-only service that returns `{ kind, count, branch, href }`; each kind is skipped when the person may not act on it. No new table.
- **Tests:** each kind appears and clears; a branch administrator never sees another branch's counts.

### A2. Sign in again without losing what was typed (Small)
- **Today:** when a session ends, saving marks is refused and signing in again means leaving the page, so the typed marks go.
- **Design:** one dialog, opened by a `401` from a save: password (and the second step where it is on), then the same request is sent again. Used by mark entry, the register and forms. It must refuse to continue if a **different** person signs in.

### A3. Latest published result on the family overview (Small)
- The fee balance is already there. Add the latest published term: average, position where the card shows it, and a link to the card. Published results only; the same access switches as the Results section.

### A4. Blank sheets to print (Small)
- Mark sheet (pupils down, the scheme's parts across), a week's register, and the trait sheet of the pupil's card layout, per arm, with the school header. Print styles only; no new data.

### A5. Timetable print and PDF (Small)
- A print layout of the class and teacher timetables, and the PDF export the broadsheet already uses.

### A6. Tell families when results are published (Small)
- **Today:** message templates for "results published" exist; nothing sends them on publish.
- **Design:** a per-branch switch, off to start with. Publishing queues one message per guardian (not per child), after the transaction, through the existing queue and delivery log. Unpublish and publish again does not send twice.
- **Needs:** SMS or e-mail provider keys on the hosted site. `docs/open-items.md` recorded on 2026-11-12 that none were set.

## 2b. Online tests, straight after the quick gains

### A7. Score transfer: a quiz's marks into the mark sheet (Small to Medium)
- **Today:** quizzes are marked by the app, but the teacher retypes each score into the mark sheet.
- **Add:** from a quiz, choose the class and the part of the assessment scheme; the column is filled for the pupils who took it, scaled to the part's maximum. The teacher checks the sheet before it is saved.
- **Rules:** only someone who may enter that sheet's marks; only sheets still open for entry; a pupil who did not take the quiz is left as they are; a mark already typed is replaced only after saying so; audited.

### A8. Import questions from a file (Small to Medium)
- **Today:** questions are typed one at a time.
- **Add:** import from Excel or CSV with a template, then from Word or pasted text. Every row is shown with its problems before anything is saved. Imported questions go through the same review as typed ones.

## 3. Phase B: families pay fees online (Medium)

- **Today:** an administrator can start a Paystack payment for an invoice (`POST /api/v1/finance/invoices/[id]/pay`), and the signed webhook records it. Families can see invoices but have no way to pay.
- **Add:** a portal route that starts a payment for one invoice of a child the sign-in reaches, where the branch lets guardians see invoices; a "Pay" button; a return page that shows the state **read from our own records**; the receipt.
- **Rules:** the server decides the amount (the balance, or a part the branch's part-payment rules allow) and never takes it from the browser; the webhook is the only thing that marks money as received; a second click reuses the open attempt; rate limited; audited.
- **Before live:** live keys, the webhook address set at Paystack, one real small payment and its refund.

## 4. Phase C: reports for the head teacher (Medium)

- Best pupils by class and branch; pupils below a pass mark or an attendance line; class and subject averages; term against term; split by gender.
- Published results only, per branch, read-only, printable and exportable. The pass mark and attendance line are branch settings with today's promotion pass mark as the default.

## 5. Phase D: results (Medium)

| Item | Design note |
| --- | --- |
| Absent or exempt, instead of a zero or an empty row | A status on the result (`SAT`, `ABSENT`, `EXEMPT`); shown as a word on the card; a migration; decision D2 |
| Richer promotion rules | Besides the average: a number of subjects passed, named subjects that must be passed, an attendance line. Advice only; the decision stays the person's |
| Mid-term and mid-session report | A card limited to chosen parts of the scheme, with its own title |
| Report card options | Class average, highest and lowest per subject, next term's fee, the pupil's photo: each an option of the layout, off to start with |
| Continue where I stopped | Unfinished mark sheets on the teacher's overview |

## 6. Phase E: larger modules (each with its own design first)

| Module | Starting point |
| --- | --- |
| Online admissions | Task 0030, section 7, rewritten for one school with branches (`branchId` scoping, not tenants). Form, fee, review, admit, enrol without retyping, letters |
| Staff attendance, then leave, then payroll | Task 0030, sections 2 and 2.3 (parked; its questions are still open) |
| Expenses and budget, with sibling discounts and a family statement | Builds on finance |
| ID cards with a QR code | Builds on photos; the code carries a random token, never the admission number |
| Gate pass | Who may collect a child, and a record of each collection |
| Early years records | Milestones in place of marks, if the nursery classes want it |
| Website editor | News, staff and gallery pages edited without a developer |

## 7. Later: may be built in future

Nothing here is ruled out (maintainer, 2027-01-02). The second column is what has to be settled before each one starts.

| Feature | Before it starts |
| --- | --- |
| AI: report card comments, lesson notes and plans, tutor, chat, question generation, essay marking, reading a photographed mark sheet | School data would go to an outside service and it costs money each month: decision D4 |
| Exam timetable and timetable generator | A design of its own; the printable timetable (A5) covers the daily need meanwhile |
| Online test extras: live monitor during a test, anti-cheat (full screen, tab-switch record) | Decide how strict; a browser can only deter |
| Offline exam program for a computer lab | A large piece of work on its own |
| Past examination questions (JAMB, WAEC, NECO) | The right to use them |
| Parents registering themselves, with approval | Protection against abuse; the office and guardian import cover it today |
| Front desk: visitors, appointments, enquiries, calls, complaints, post, lost property (gate pass is in phase E) | Which of these the school would really use |
| Parent follow-up: complaints with deadlines, follow-ups, feedback; newsletters | As above |
| Points, badges and leaderboard for pupils | A school that wants them |
| A separate Android app | The web app can already be installed on a phone |
| Alumni records, enrolment checker, in-app help videos and changelog | When asked for |

## 8. Decisions

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | Online payment: may a family pay part of an invoice, and who pays the gateway's charge? | Follow the branch's existing part-payment rules; the family pays the charge, shown before they pay |
| D2 | An absent pupil: counted in the average and position? | Not counted in either; the card says "Absent" |
| D3 | Which large module first? | Admissions, if intake is to move online; otherwise staff attendance |
| D4 | Any AI feature at all? | Not until there is a budget and a written rule for what may leave the school |

## 9. Keeping in step with Octalve Edu

Each item that ships is added to the list of changes to carry over. The Octalve design stays canonical for shared parts; for payments and absences, check whether it already has its own before designing here.
