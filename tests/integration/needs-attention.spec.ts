import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { makeClassTeacher, resultsWorld } from "../support/results-world";
import { needsAttention, type AttentionKind } from "@/lib/dashboard/attention";

// What is waiting for one member of staff (task 0199): each line appears when there is something to do and goes when it is done, and nobody is counted anything outside their own
// branches or beyond what they may act on.

const WEDNESDAY = new Date("2026-10-14T09:00:00Z"); // inside the world's term, which starts 2026-09-01
const SATURDAY = new Date("2026-10-17T09:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

let home: { id: string };
let other: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
  other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
});

const branchAdmin = () => createUser({ role: Role.ADMIN, superAdmin: false });
const teacher = () => createUser({ role: Role.TEACHING_STAFF });
const of = async (userId: string, kind: AttentionKind, now = WEDNESDAY) =>
  (await needsAttention(userId, now)).filter((i) => i.kind === kind);
type World = Awaited<ReturnType<typeof resultsWorld>>;

const staffRecordOf = async (userId: string, branchId: string) =>
  (await db.staffRecord.findFirst({ where: { branchId, userId } })) ??
  (await db.staffRecord.create({ data: { branchId, userId, category: "TEACHING", firstName: "Class", lastName: "Teacher" } }));

const result = async (w: World, branchId: string, enteredBy: string, status: "DRAFT" | "SUBMITTED" | "APPROVED") => {
  const at = new Date("2026-10-10T10:00:00Z");
  return db.result.create({
    data: {
      branchId,
      studentId: w.student.id,
      subjectId: w.subject.id,
      periodId: w.period.id,
      classArmId: w.arm.id,
      schemeId: w.scheme.id,
      scaleId: w.scale.id,
      componentScores: [
        { name: "Test 1", max: 20, score: 15 },
        { name: "Test 2", max: 20, score: 10 },
      ],
      examScore: 40,
      examMax: 60,
      caTotal: 25,
      total: 65,
      maxScore: 100,
      gradeLetter: "C",
      gradeRemark: "Credit",
      enteredByUserId: enteredBy,
      status,
      ...(status === "DRAFT" ? {} : { submittedAt: at, submittedByUserId: enteredBy }),
      ...(status === "APPROVED" ? { approvedAt: at, approvedByUserId: enteredBy } : {}),
    },
  });
};

test.describe("registers", () => {
  const take = (w: World, branchId: string, date = "2026-10-14") =>
    db.attendanceRecord.create({ data: { branchId, studentId: w.student.id, date: day(date), status: "PRESENT" } });

  test("a class with pupils and no register today is counted until it is taken", async () => {
    const admin = await branchAdmin();
    const w = await resultsWorld(home.id);
    await db.classArm.create({ data: { branchId: home.id, classGroupId: w.group.id, name: "Empty" } }); // no pupils: nothing to take
    await take(w, home.id, "2026-10-13"); // yesterday's does not count
    const [item] = await of(admin.id, "register");
    expect(item).toMatchObject({ count: 1, branchId: home.id, href: `/attendance?branch=${home.id}&arm=${w.arm.id}` });
    await take(w, home.id);
    expect(await of(admin.id, "register")).toEqual([]);
  });

  test("nothing is asked on a Saturday, during a break or before the term starts", async () => {
    const admin = await branchAdmin();
    const w = await resultsWorld(home.id);
    expect(await of(admin.id, "register", SATURDAY)).toEqual([]);
    expect(await of(admin.id, "register", new Date("2026-08-26T09:00:00Z"))).toEqual([]);
    await db.academicBreak.create({
      data: { branchId: home.id, periodId: w.period.id, label: "Mid-term", startDate: day("2026-10-12"), endDate: day("2026-10-16") },
    });
    expect(await of(admin.id, "register")).toEqual([]);
  });

  test("the days a branch has chosen are the days a register is expected", async () => {
    const admin = await branchAdmin();
    await resultsWorld(home.id);
    await db.settingValue.create({ data: { scope: "BRANCH", branchId: home.id, key: "calendar.schoolDays", value: [3, 6] } });
    expect(await of(admin.id, "register", SATURDAY)).toHaveLength(1); // Wednesday and Saturday are chosen
    expect(await of(admin.id, "register", WEDNESDAY)).toHaveLength(1);
    expect(await of(admin.id, "register", new Date("2026-10-15T09:00:00Z"))).toEqual([]); // Thursday is not
  });

  test("a class with its own days is asked on those, whatever the branch's are", async () => {
    const admin = await branchAdmin();
    const weekday = await resultsWorld(home.id);
    const weekend = await resultsWorld(home.id, "second", true);
    await db.classGroup.update({ where: { id: weekend.group.id }, data: { schoolDays: [6, 7] } });
    const asked = async (now: Date) => (await of(admin.id, "register", now)).map((i) => i.href);
    expect(await asked(WEDNESDAY)).toEqual([`/attendance?branch=${home.id}&arm=${weekday.arm.id}`]);
    expect(await asked(SATURDAY)).toEqual([`/attendance?branch=${home.id}&arm=${weekend.arm.id}`]);
  });

  test("a teacher is asked only for the class whose register they keep, and not for another branch's", async () => {
    const kept = await teacher();
    const idle = await teacher();
    const mine = await resultsWorld(home.id);
    await resultsWorld(home.id, "second", true); // another class of the branch
    await resultsWorld(other.id);
    await makeClassTeacher(kept.id, home.id, mine.arm.id);
    expect((await of(kept.id, "register")).map((i) => [i.branchId, i.count])).toEqual([[home.id, 1]]);
    expect(await of(idle.id, "register")).toEqual([]);
  });

  test("a branch administrator is never counted another branch's classes", async () => {
    const admin = await branchAdmin();
    await resultsWorld(other.id);
    expect(await needsAttention(admin.id, WEDNESDAY)).toEqual([]);
  });
});

test.describe("results", () => {
  test("a submitted sheet waits for the administrator and for an approver with that class, not for other staff", async () => {
    const admin = await branchAdmin();
    const approver = await teacher();
    const bystander = await teacher();
    const author = await teacher();
    const w = await resultsWorld(home.id);
    await db.membership.updateMany({ where: { userId: approver.id }, data: { permissions: ["CAN_APPROVE_RESULTS"] } });
    await db.resultApprovalScope.create({ data: { branchId: home.id, userId: approver.id, kind: "CLASS", classGroupId: w.group.id } });
    await result(w, home.id, author.id, "SUBMITTED");
    for (const who of [admin, approver]) {
      const [item] = await of(who.id, "results-review");
      expect(item).toMatchObject({ count: 1, branchId: home.id, href: `/results?tab=review&branch=${home.id}` });
    }
    expect(await of(bystander.id, "results-review")).toEqual([]);
    expect(await of(author.id, "results-review")).toEqual([]);
  });

  test("a sheet an administrator submitted themselves does not wait for them unless they may approve their own", async () => {
    const admin = await branchAdmin();
    const head = await createUser({ role: Role.ADMIN }); // a superadmin may approve their own
    const w = await resultsWorld(home.id);
    await result(w, home.id, admin.id, "SUBMITTED");
    expect(await of(admin.id, "results-review")).toEqual([]);
    expect((await of(head.id, "results-review")).map((i) => i.count)).toEqual([1]);
    await db.adminSelfApprovalGrant.create({ data: { branchId: home.id, adminUserId: admin.id, grantedBySuperadminId: head.id } });
    expect((await of(admin.id, "results-review")).map((i) => i.count)).toEqual([1]);
  });

  test("an approved sheet waits for an administrator to publish it", async () => {
    const admin = await branchAdmin();
    const author = await teacher();
    const w = await resultsWorld(home.id);
    await result(w, home.id, author.id, "APPROVED");
    const [item] = await of(admin.id, "results-publish");
    expect(item).toMatchObject({ count: 1, href: `/results?tab=review&branch=${home.id}` });
    expect(await of(author.id, "results-publish")).toEqual([]);
    expect(await of(admin.id, "results-review")).toEqual([]);
  });

  test("where the branch asks for it, a sheet waits for the head of department first", async () => {
    const admin = await branchAdmin();
    const head = await teacher();
    const author = await teacher();
    const w = await resultsWorld(home.id);
    const department = await db.department.create({ data: { branchId: home.id, name: "Sciences" } });
    await db.subject.update({ where: { id: w.subject.id }, data: { departmentId: department.id } });
    const record = await staffRecordOf(head.id, home.id);
    await db.departmentMember.create({ data: { branchId: home.id, departmentId: department.id, staffRecordId: record.id, isHead: true } });
    await db.settingValue.create({ data: { scope: "BRANCH", branchId: home.id, key: "results.departmentHeadReview", value: true } });
    await result(w, home.id, author.id, "SUBMITTED");
    const [item] = await of(head.id, "department-review");
    expect(item).toMatchObject({ count: 1, href: `/results?tab=department&branch=${home.id}` });
    expect(await of(admin.id, "results-review")).toEqual([]);
    expect(await of(admin.id, "department-review")).toEqual([]);
  });

  test("marks still to enter are counted for the administrator and for the teacher of the subject, until they are in", async () => {
    const admin = await branchAdmin();
    const taught = await teacher();
    const w = await resultsWorld(home.id);
    await resultsWorld(home.id, "second", true); // a subject the teacher does not teach
    const record = await staffRecordOf(taught.id, home.id);
    await db.staffSubjectAssignment.create({
      data: { branchId: home.id, staffRecordId: record.id, subjectId: w.subject.id, classArmId: w.arm.id },
    });
    const [forAdmin] = await of(admin.id, "marks");
    expect(forAdmin).toMatchObject({ count: 2, href: `/results?tab=enter&branch=${home.id}` });
    expect((await of(taught.id, "marks")).map((i) => i.count)).toEqual([1]);
    await result(w, home.id, taught.id, "DRAFT");
    expect((await of(admin.id, "marks")).map((i) => i.count)).toEqual([1]);
    expect(await of(taught.id, "marks")).toEqual([]);
  });
});

test.describe("requests and money", () => {
  test("a guardian suggestion waits for the branch's administrator only", async () => {
    const admin = await branchAdmin();
    const author = await teacher();
    await db.guardianSuggestion.create({
      data: { branchId: home.id, requestedById: author.id, name: "Maryam Bello", phone: "08030000001" },
    });
    await db.guardianSuggestion.create({
      data: { branchId: other.id, requestedById: author.id, name: "Other Person", phone: "08030000002" },
    });
    const [item] = await of(admin.id, "guardian-suggestions");
    expect(item).toMatchObject({ count: 1, href: "/approvals?tab=suggestions" });
    expect(await of(author.id, "guardian-suggestions")).toEqual([]);
  });

  test("an email change waits for someone who may approve it, never for the person who asked", async () => {
    const admin = await branchAdmin();
    const asker = await teacher();
    await db.emailChangeRequest.create({ data: { userId: asker.id, newEmail: "new.address@test.example", requiredLevel: "ADMIN" } });
    const [item] = await of(admin.id, "email-changes");
    expect(item).toMatchObject({ count: 1, href: "/approvals?tab=email" });
    expect(await of(asker.id, "email-changes")).toEqual([]);
  });

  test("new subjects for the catalogue are a superadmin's to decide", async () => {
    const admin = await branchAdmin();
    const head = await createUser({ role: Role.ADMIN });
    await db.subject.create({ data: { branchId: home.id, name: "Robotics" } });
    const [item] = await of(head.id, "catalogue-subjects");
    expect(item).toMatchObject({ count: 1, title: "1 new subject waiting for approval", href: "/academics?tab=catalogue" });
    expect(await of(admin.id, "catalogue-subjects")).toEqual([]);
  });

  test("unpaid invoices past their due date are counted with what is owed", async () => {
    const admin = await branchAdmin();
    const w = await resultsWorld(home.id);
    const invoice = await db.invoice.create({
      data: {
        branchId: home.id,
        studentId: w.student.id,
        periodId: w.period.id,
        invoiceNo: "INV-1",
        totalAmount: 5000,
        amountPaid: 1500,
        status: "PARTIALLY_PAID",
        dueDate: day("2026-10-14"), // due today: not yet late
      },
    });
    expect(await of(admin.id, "overdue-invoices")).toEqual([]);
    await db.invoice.update({ where: { id: invoice.id }, data: { dueDate: day("2026-10-13") } });
    const [item] = await of(admin.id, "overdue-invoices");
    expect(item).toMatchObject({ count: 1, title: "1 invoice overdue", href: `/finance?branch=${home.id}` });
    expect(item.why).toContain("3,500");
    await db.invoice.update({ where: { id: invoice.id }, data: { amountPaid: 5000, status: "PAID" } });
    expect(await of(admin.id, "overdue-invoices")).toEqual([]);
  });

  test("the day's registers come first, then decisions, then marks, then fees; students and parents are shown nothing", async () => {
    const admin = await branchAdmin();
    const pupil = await createUser({ role: Role.STUDENT });
    const parent = await createUser({ role: Role.PARENT });
    const author = await teacher();
    const w = await resultsWorld(home.id);
    await db.guardianSuggestion.create({
      data: { branchId: home.id, requestedById: author.id, name: "Maryam Bello", phone: "08030000001" },
    });
    await db.invoice.create({
      data: {
        branchId: home.id,
        studentId: w.student.id,
        periodId: w.period.id,
        invoiceNo: "INV-2",
        totalAmount: 100,
        status: "UNPAID",
        dueDate: day("2026-10-01"),
      },
    });
    expect((await needsAttention(admin.id, WEDNESDAY)).map((i) => i.kind)).toEqual([
      "register",
      "guardian-suggestions",
      "marks",
      "overdue-invoices",
    ]);
    expect(await needsAttention(pupil.id, WEDNESDAY)).toEqual([]);
    expect(await needsAttention(parent.id, WEDNESDAY)).toEqual([]);
  });
});
