import "../support/env";
import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0146 over real HTTP: who may upload and remove the principal's signature, the stamp and a class teacher's signature; when a report card carries them; the family portal. The
// server under test keeps pictures in its own memory.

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

const asRole = async (role: Role, branchId = home.id) => {
  const user = await createUser({ superAdmin: false });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const staffMember = async (firstName = "Tola") => {
  const who = await asRole(Role.TEACHING_STAFF);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: who.user.id, category: "TEACHING", firstName, lastName: "Ade" },
  });
  return { ...who, record };
};
const scribble = async () =>
  sharp({ create: { width: 400, height: 160, channels: 3, background: "#ffffff" } })
    .composite([{ input: { create: { width: 180, height: 20, channels: 3, background: "#101060" } }, left: 100, top: 70 }])
    .png()
    .toBuffer();
const form = (file: Uint8Array) => {
  const data = new FormData();
  data.append("file", new Blob([file as BlobPart], { type: "image/png" }), "signature.png");
  return data;
};
const put = async (path: string, cookie: string | undefined, file?: Uint8Array) =>
  api(path, { method: "POST", cookie, form: form(file ?? (await scribble())) });
const school = (kind: "principal" | "stamp", branchId = home.id) => `/api/v1/settings/report-signatures/${kind}?branchId=${branchId}`;
const mine = (staffId: string) => `/api/v1/staff/${staffId}/signature`;

type World = Awaited<ReturnType<typeof resultsWorld>>;
const mark = (w: World, enteredBy: string, status: "PUBLISHED" | "SUBMITTED", subjectId = w.subject.id) =>
  db.result.create({
    data: {
      branchId: home.id,
      studentId: w.student.id,
      subjectId,
      periodId: w.period.id,
      classArmId: w.arm.id,
      schemeId: w.scheme.id,
      scaleId: w.scale.id,
      componentScores: [{ name: "Test 1", max: 20, score: 15 }],
      examScore: 40,
      examMax: 60,
      caTotal: 25,
      total: 65,
      maxScore: 100,
      gradeLetter: "C",
      gradeRemark: "Credit",
      enteredByUserId: enteredBy,
      status,
      submittedAt: new Date(),
      submittedByUserId: enteredBy,
      ...(status === "PUBLISHED"
        ? {
            approvedAt: new Date(),
            approvedByUserId: enteredBy,
            publishedAt: new Date(),
            verificationToken: `sig-${subjectId}`,
            verificationHash: `sig-${subjectId}`,
          }
        : {}),
    },
  });
const card = async (w: World, cookie: string, preview = false) => {
  const res = await api(`/api/v1/students/${w.student.id}/report-card?periodId=${w.period.id}${preview ? "&preview=true" : ""}`, {
    cookie,
  });
  expect(res.status, res.text).toBe(200);
  return res.json.data.card as {
    signatures: null | (Record<"principal" | "stamp" | "teacher", { src: string; size: number } | null> & { stampPosition?: string });
  };
};

test("the school's two pictures and settings are its administrators' alone", async () => {
  const admin = await asRole(Role.ADMIN);
  const teacher = await staffMember();
  const elsewhere = await asRole(Role.ADMIN, other.id);
  const settings = `/api/v1/settings/report-signatures?branchId=${home.id}`;

  expect((await put(school("principal"), teacher.cookie)).status).toBe(403);
  expect((await put(school("principal"), elsewhere.cookie)).status).toBe(404);
  expect((await put(school("principal"), undefined)).status).toBe(401);
  expect((await api(settings, { cookie: teacher.cookie })).status).toBe(403);
  expect((await api(settings, { cookie: elsewhere.cookie })).status).toBe(404);
  expect((await put(`/api/v1/settings/report-signatures/seal?branchId=${home.id}`, admin.cookie)).status).toBe(404);
  expect(await db.reportSignature.count()).toBe(0);

  const saved = await put(school("principal"), admin.cookie);
  expect(saved.status, saved.text).toBe(201);
  expect(saved.json.data.src).toMatch(/^data:image\/png;base64,/);
  expect((await put(school("stamp"), admin.cookie)).status).toBe(201);
  expect((await put(school("stamp"), admin.cookie)).status).toBe(201);
  expect(await db.reportSignature.count()).toBe(2);
  expect((await put(school("stamp"), admin.cookie, new TextEncoder().encode("not a picture"))).status).toBe(400);

  const read = await api(settings, { cookie: admin.cookie });
  expect(read.json.data.settings).toEqual({
    enabled: true,
    stampEnabled: true,
    stampOnPreview: false,
    principal: 4,
    stamp: 4,
    teacher: 4,
    stampPosition: "AUTO",
  });
  expect(read.json.data.images.principal).toMatch(/^data:image\/png/);
  expect(read.json.data.defaultStamp).toMatch(/^data:image\/png;base64,/); // what a card prints while no stamp is uploaded
  expect(read.text).not.toContain("aleemaan/signatures");
  const changed = await api(settings.split("?")[0], { method: "PUT", cookie: admin.cookie, body: { branchId: home.id, stamp: 7 } });
  expect(changed.json.data.settings).toMatchObject({ stamp: 7, principal: 4 });
  const placed = await api(settings.split("?")[0], {
    method: "PUT",
    cookie: admin.cookie,
    body: { branchId: home.id, stampPosition: "LEFT" },
  });
  expect(placed.json.data.settings).toMatchObject({ stampPosition: "LEFT", stamp: 7 });
  // All five places (equally spaced along the card) and automatic are accepted, in any order; the last one stays.
  for (const place of ["RIGHT", "RIGHT_MIDDLE", "MIDDLE", "LEFT_MIDDLE", "AUTO", "LEFT"]) {
    const put = await api(settings.split("?")[0], {
      method: "PUT",
      cookie: admin.cookie,
      body: { branchId: home.id, stampPosition: place },
    });
    expect(put.status, place).toBe(200);
    expect(put.json.data.settings.stampPosition, place).toBe(place);
  }
  for (const bad of [
    { stamp: 10 },
    { stamp: 1.5 },
    { colour: "red" },
    { stampPosition: "CENTRE" },
    { stampPosition: "left" },
    { stampPosition: "MIDDLE_LEFT" },
    {},
  ])
    expect((await api(settings.split("?")[0], { method: "PUT", cookie: admin.cookie, body: { branchId: home.id, ...bad } })).status).toBe(
      400,
    );

  expect((await api(school("principal"), { method: "DELETE", cookie: admin.cookie })).status).toBe(200);
  expect(await db.reportSignature.count()).toBe(1);
  expect(await db.auditLog.count({ where: { action: { in: ["SIGNATURE_SET", "SIGNATURE_REMOVED"] } } })).toBe(4);
});

test("only the teacher puts up their signature; an administrator may take it down; nobody else knows of it", async () => {
  const admin = await asRole(Role.ADMIN);
  const teacher = await staffMember("Tola");
  const colleague = await staffMember("Sade");
  const path = mine(teacher.record.id);

  expect((await put(path, admin.cookie)).status).toBe(403);
  expect((await put(path, colleague.cookie)).status).toBe(404);
  expect((await api(path, { cookie: colleague.cookie })).status).toBe(404);
  expect((await put(path, teacher.cookie)).status).toBe(201);
  expect((await api(path, { cookie: teacher.cookie })).json.data).toMatchObject({ mayUpload: true });
  expect((await api(path, { cookie: admin.cookie })).json.data).toMatchObject({ mayUpload: false });
  expect((await api(path, { method: "DELETE", cookie: colleague.cookie })).status).toBe(404);
  expect((await api(path, { method: "DELETE", cookie: admin.cookie })).status).toBe(200);
  expect(await db.reportSignature.count()).toBe(0);
});

test("a card carries them only when published, whole, in the current session and switched on; the class teacher's is that of its class", async () => {
  const w = await resultsWorld(home.id, "mine");
  const admin = await asRole(Role.ADMIN);
  const teacher = await staffMember();
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: teacher.record.id } });
  await put(school("principal"), admin.cookie);
  await put(school("stamp"), admin.cookie);
  await put(mine(teacher.record.id), teacher.cookie);

  expect((await card(w, admin.cookie)).signatures).toBeNull(); // nothing published
  await mark(w, admin.user.id, "PUBLISHED");
  const signed = (await card(w, admin.cookie)).signatures!;
  expect(signed.principal?.src).toMatch(/^data:image\/png/);
  expect(signed.stamp?.size).toBe(4);
  expect(signed.teacher?.src).toMatch(/^data:image\/png/);
  expect((await card(w, admin.cookie, true)).signatures).toBeNull(); // a preview is never signed

  await db.academicSession.update({ where: { id: w.session.id }, data: { status: "CLOSED" } });
  expect((await card(w, admin.cookie)).signatures).toBeNull(); // an old session's card keeps its lines
  await db.academicSession.update({ where: { id: w.session.id }, data: { status: "ACTIVE" } });

  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: null } });
  expect((await card(w, admin.cookie)).signatures?.teacher).toBeNull();

  const turn = (enabled: boolean) =>
    api("/api/v1/settings/report-signatures", { method: "PUT", cookie: admin.cookie, body: { branchId: home.id, enabled } });
  await turn(false);
  expect((await card(w, admin.cookie)).signatures).toBeNull();
  await turn(true);
  expect((await card(w, admin.cookie)).signatures).not.toBeNull();

  // Task 0171: the stamp's own switch takes only the stamp off the card; the position the school chose travels with it.
  const stampSwitch = (stampEnabled: boolean) =>
    api("/api/v1/settings/report-signatures", { method: "PUT", cookie: admin.cookie, body: { branchId: home.id, stampEnabled } });
  expect((await card(w, admin.cookie)).signatures?.stampPosition).toBe("AUTO");
  await api("/api/v1/settings/report-signatures", {
    method: "PUT",
    cookie: admin.cookie,
    body: { branchId: home.id, stampPosition: "MIDDLE" },
  });
  expect((await card(w, admin.cookie)).signatures?.stampPosition).toBe("MIDDLE");
  expect((await stampSwitch(false)).status).toBe(200);
  const unstamped = (await card(w, admin.cookie)).signatures!;
  expect(unstamped.stamp).toBeNull();
  expect(unstamped.principal?.src).toMatch(/^data:image\/png/);
  expect(
    (
      await api("/api/v1/settings/report-signatures", {
        method: "PUT",
        cookie: admin.cookie,
        body: { branchId: home.id, stampEnabled: "yes" },
      })
    ).status,
  ).toBe(400);
  await stampSwitch(true);
  expect((await card(w, admin.cookie)).signatures?.stamp?.size).toBe(4);

  // part of the term still unpublished (last: a submitted result cannot be deleted again)
  const second = await db.subject.create({ data: { branchId: home.id, name: "English mine" } });
  await db.subjectOffering.create({ data: { branchId: home.id, classGroupId: w.group.id, subjectId: second.id } });
  await mark(w, admin.user.id, "SUBMITTED", second.id);
  expect((await card(w, admin.cookie)).signatures).toBeNull();
});

test("a branch that uploaded no stamp prints the school's default one; its own stamp replaces it; the switches take it off (task 0178)", async () => {
  const w = await resultsWorld(home.id, "dflt");
  const admin = await asRole(Role.ADMIN);
  await mark(w, admin.user.id, "PUBLISHED");

  const fallback = (await card(w, admin.cookie)).signatures!;
  expect(fallback.stamp?.src).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
  expect(fallback.stamp?.size).toBe(4);
  expect([fallback.principal, fallback.teacher]).toEqual([null, null]); // only the stamp has a default
  expect(await db.reportSignature.count()).toBe(0); // nothing is stored for it

  expect((await put(school("stamp"), admin.cookie)).status).toBe(201);
  const own = (await card(w, admin.cookie)).signatures!.stamp!;
  expect(own.src).toMatch(/^data:image\/png/);
  expect(own.src).not.toBe(fallback.stamp!.src); // the school's own upload always wins

  const set = (body: Record<string, unknown>) =>
    api("/api/v1/settings/report-signatures", { method: "PUT", cookie: admin.cookie, body: { branchId: home.id, ...body } });
  await db.reportSignature.deleteMany({});
  expect((await card(w, admin.cookie)).signatures!.stamp?.src).toBe(fallback.stamp!.src); // removing the upload brings the default back
  expect((await set({ stampEnabled: false })).status).toBe(200);
  expect((await card(w, admin.cookie)).signatures!.stamp).toBeNull(); // the stamp switch takes the default off too
  expect((await set({ stampEnabled: true, enabled: false })).status).toBe(200);
  expect((await card(w, admin.cookie)).signatures).toBeNull(); // so does the school's switch
  expect((await card(w, admin.cookie, true)).signatures).toBeNull(); // and a preview is not stamped unless the school asks

  // the school may ask for the stamp on previews (task 0181): the stamp alone, and nothing while the stamp or the school's switch is off
  expect((await set({ enabled: true, stampOnPreview: true })).status).toBe(200);
  expect((await card(w, admin.cookie, true)).signatures).toMatchObject({
    principal: null,
    teacher: null,
    stamp: { src: fallback.stamp!.src },
  });
  expect((await set({ stampEnabled: false })).status).toBe(200);
  expect((await card(w, admin.cookie, true)).signatures).toBeNull();
});

test("the family portal's card is signed too", async () => {
  const w = await resultsWorld(home.id, "mine");
  await db.branch.update({ where: { id: home.id }, data: { parentLoginEnabled: true, legacyPortalSecrets: true } });
  await db.studentRecord.update({ where: { id: w.student.id }, data: { guardianName: "Mama Amina", guardianPhone: "08031234567" } });
  const admin = await asRole(Role.ADMIN);
  await put(school("principal"), admin.cookie);
  await mark(w, admin.user.id, "PUBLISHED");

  const signed = await api("/api/v1/portal/session", { body: { admissionNo: w.student.admissionNo, secret: "08031234567" } });
  expect(signed.status, signed.text).toBe(200);
  const cookie = signed.setCookies.map((c) => c.split(";")[0]).join("; ");
  const results = await api(`/api/v1/portal/students/${w.student.id}/results`, { cookie });
  expect(results.status, results.text).toBe(200);
  expect(results.json.data.reportCards[0].card.signatures.principal.src).toMatch(/^data:image\/png/);
});
