import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";
import { resultFootprint } from "../support/result-footprint";

// Task 0138 against the database and over HTTP: every kind of record that gained an Arabic name saves it when given, works without it, and clears it with ""; the catalogue's reaches a
// branch's subject; search finds a person by it; an export carries it; and the report card prints it.

let home: { id: string };
let cookie: string;
let adminId: string;
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
  const user = await createUser({ superAdmin: true });
  adminId = user.id;
  await db.membership.create({ data: { userId: user.id, branchId: home.id, role: Role.ADMIN } });
  cookie = cookieHeader((await loginAs(user)).token!);
});
test.afterAll(async () => {
  await resetDatabase();
});

const post = async (url: string, body: object) => {
  const res = await api(url, { method: "POST", cookie, body });
  expect(res.status, res.text).toBeLessThan(300);
  return res;
};
const patch = async (url: string, body: object) => {
  const res = await api(url, { method: "PATCH", cookie, body });
  expect(res.status, res.text).toBe(200);
  return res;
};

test("classes, arms, subjects and sessions: optional, saved, cleared with an empty box, and a hidden character is refused", async () => {
  await post("/api/v1/academics/class-groups", { branchId: home.id, name: "Plain" });
  await post("/api/v1/academics/class-groups", { branchId: home.id, name: "Primary 1", arabicText: " الأول " });
  const plain = await db.classGroup.findFirstOrThrow({ where: { name: "Plain" } });
  const group = await db.classGroup.findFirstOrThrow({ where: { name: "Primary 1" } });
  expect([plain.arabicText, group.arabicText]).toEqual([null, "الأول"]);
  await patch(`/api/v1/academics/class-groups/${group.id}`, { name: "Primary 1" });
  expect((await db.classGroup.findUniqueOrThrow({ where: { id: group.id } })).arabicText).toBe("الأول"); // left out: untouched
  await patch(`/api/v1/academics/class-groups/${group.id}`, { arabicText: "" });
  expect((await db.classGroup.findUniqueOrThrow({ where: { id: group.id } })).arabicText).toBeNull();

  await post("/api/v1/academics/arms", { classGroupId: group.id, name: "A", arabicText: "أ" });
  await post("/api/v1/academics/arms", { classGroupId: group.id, name: "B" });
  const arms = await db.classArm.findMany({ where: { classGroupId: group.id }, orderBy: { name: "asc" } });
  expect(arms.map((a) => a.arabicText)).toEqual(["أ", null]);

  await post("/api/v1/academics/subjects", { branchId: home.id, name: "Hadith", arabicText: "الحديث" });
  await post("/api/v1/academics/subjects", { branchId: home.id, name: "English" });
  const listed = await api(`/api/v1/academics/subjects?branchId=${home.id}`, { cookie });
  expect(listed.text).toContain("الحديث");
  const refused = await api("/api/v1/academics/subjects", {
    method: "POST",
    cookie,
    body: { branchId: home.id, name: "Spoof", arabicText: "ا\u202eب" },
  });
  expect(refused.status, refused.text).toBe(400);

  await post("/api/v1/academics/sessions", {
    branchId: home.id,
    label: "2031/2032",
    startDate: "2031-09-01",
    endDate: "2032-07-31",
    arabicText: "١٤٥٣",
  });
  const session = await db.academicSession.findFirstOrThrow({ where: { label: "2031/2032" } });
  expect(session.arabicText).toBe("١٤٥٣");
  await patch(`/api/v1/academics/sessions/${session.id}`, { arabicText: "" });
  expect((await db.academicSession.findUniqueOrThrow({ where: { id: session.id } })).arabicText).toBeNull();
});

test("the catalogue's Arabic name reaches a branch's subject without being copied, and its own wins", async () => {
  await post("/api/v1/subject-catalog/import", {
    dryRun: false,
    rows: [
      { line: 2, values: { name: "Theology", tags: "arabic", arabicText: "التوحيد" } },
      { line: 3, values: { name: "Spelling", tags: "arabic" } },
    ],
  });
  const entry = await db.subjectCatalog.findFirstOrThrow({ where: { name: "Theology" } });
  expect(entry.arabicText).toBe("التوحيد");
  await post(`/api/v1/subject-catalog/${entry.id}/branches`, { branchIds: [home.id] });
  const subject = await db.subject.findFirstOrThrow({ where: { branchId: home.id, catalogId: entry.id } });
  expect(subject.arabicText).toBeNull();
  const list = async () => (await api(`/api/v1/academics/subjects?branchId=${home.id}`, { cookie })).text;
  expect(await list()).toContain('"catalogArabicText":"التوحيد"');
  await patch(`/api/v1/academics/subjects/${subject.id}`, { arabicText: "العقيدة" });
  expect(await list()).toContain('"arabicText":"العقيدة"');
  const out = await post("/api/v1/exports", { kind: "subjects", branchId: home.id, scope: "all" });
  expect(out.text).toContain("Arabic name");
  expect(out.text).toContain("العقيدة");
});

test("pupils and staff: optional, saved, found by it, exported; a pupil's audit never carries the name", async () => {
  await post("/api/v1/students", { branchId: home.id, firstName: "Bala", lastName: "Musa", gender: "MALE" });
  await post("/api/v1/students", { branchId: home.id, firstName: "Amina", lastName: "Yusuf", gender: "FEMALE", arabicText: "أمينة" });
  const amina = await db.studentRecord.findFirstOrThrow({ where: { firstName: "Amina" } });
  expect(amina.arabicText).toBe("أمينة");
  const found = await api(`/api/v1/students?branchId=${home.id}&q=${encodeURIComponent("أمينة")}`, { cookie });
  expect(found.status, found.text).toBe(200);
  expect(found.text).toContain("Amina");
  expect(found.text).not.toContain("Bala");
  await patch(`/api/v1/students/${amina.id}`, { arabicText: "أمينة يوسف" });
  expect((await db.studentRecord.findUniqueOrThrow({ where: { id: amina.id } })).arabicText).toBe("أمينة يوسف");
  const audits = await db.auditLog.findMany({ where: { targetId: amina.id } });
  expect(JSON.stringify(audits)).not.toContain("أمينة");
  const pupils = await post("/api/v1/exports", { kind: "pupils", branchId: home.id, scope: "all" });
  expect(pupils.text).toContain("أمينة يوسف");

  await post("/api/v1/staff", { branchId: home.id, category: "TEACHING", firstName: "Umar", lastName: "Faruq", arabicText: "عمر الفاروق" });
  await post("/api/v1/staff", { branchId: home.id, category: "TEACHING", firstName: "Zainab", lastName: "Ali" });
  const umar = await db.staffRecord.findFirstOrThrow({ where: { firstName: "Umar" } });
  const staff = await api(`/api/v1/staff?branchId=${home.id}&q=${encodeURIComponent("الفاروق")}`, { cookie });
  expect(staff.status, staff.text).toBe(200);
  expect(staff.text).toContain("Umar");
  expect(staff.text).not.toContain("Zainab");
  await patch(`/api/v1/staff/${umar.id}`, { arabicText: "" });
  expect((await db.staffRecord.findUniqueOrThrow({ where: { id: umar.id } })).arabicText).toBeNull();
  const people = await post("/api/v1/exports", { kind: "staff", branchId: home.id, scope: "all" });
  expect(people.text).toContain("Arabic name");
});

test("the report card carries the Arabic names of the pupil, the class and arm, the session and the subject", async () => {
  const w = await resultsWorld(home.id);
  await db.studentRecord.update({ where: { id: w.student.id }, data: { arabicText: "أمينة" } });
  await db.classGroup.update({ where: { id: w.group.id }, data: { arabicText: "الأول" } });
  await db.classArm.update({ where: { id: w.arm.id }, data: { arabicText: "أ" } });
  await db.academicSession.update({ where: { id: w.session.id }, data: { arabicText: "١٤٤٨" } });
  const entry = await db.subjectCatalog.create({ data: { name: w.subject.name, arabicText: "الرياضيات" } });
  await db.subject.update({ where: { id: w.subject.id }, data: { catalogId: entry.id } });
  await db.result.create({
    data: {
      branchId: home.id,
      studentId: w.student.id,
      subjectId: w.subject.id,
      periodId: w.period.id,
      classArmId: w.arm.id,
      schemeId: w.scheme.id,
      scaleId: w.scale.id,
      componentScores: [{ name: "Test 1", max: 20, score: 10 }],
      examScore: 50,
      examMax: 60,
      caTotal: 10,
      total: 60,
      maxScore: 100,
      gradeLetter: "C",
      gradeRemark: "Credit",
      enteredByUserId: adminId,
      ...resultFootprint("DRAFT", adminId),
    },
  });
  const card = await api(`/api/v1/students/${w.student.id}/report-card?periodId=${w.period.id}&preview=true`, { cookie });
  expect(card.status, card.text).toBe(200);
  for (const [key, value] of [
    ["arabicText", "أمينة"],
    ["arabicText", "الأول"],
    ["armArabicText", "أ"],
    ["sessionArabicText", "١٤٤٨"],
    ["arabicText", "الرياضيات"],
  ])
    expect(card.text, `${key} ${value}`).toContain(`"${key}":"${value}"`);
});
