import "../support/env";
import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0144 over real HTTP: who may set, see and remove a pupil's, a member of staff's and a guardian's photograph, that a replaced one is gone, what a hostile file gets, and the
// family portal. The server under test keeps pictures in its own memory.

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
const jpeg = (colour = "#3366aa") =>
  sharp({ create: { width: 320, height: 320, channels: 3, background: colour } })
    .jpeg()
    .toBuffer();
const form = (file: Uint8Array, field = "file") => {
  const data = new FormData();
  data.append(field, new Blob([file as BlobPart], { type: "image/jpeg" }), "photo.jpg");
  return data;
};
const put = async (path: string, cookie: string | undefined, file?: Uint8Array) =>
  api(path, { method: "POST", cookie, form: form(file ?? (await jpeg())) });
const get = (path: string, cookie?: string) => api(path, { cookie });

test("a pupil: set, seen, replaced and removed by an administrator; the old address stops working", async () => {
  const w = await resultsWorld(home.id, "mine");
  const admin = await asRole(Role.ADMIN);
  const path = `/api/v1/students/${w.student.id}/photo`;

  const first = await put(path, admin.cookie);
  expect(first.status, first.text).toBe(201);
  const firstUrl = first.json.data.photoUrl as string;
  expect(firstUrl).toMatch(/^\/api\/v1\/photos\/pho_[a-f0-9]{32}$/);
  const served = await get(firstUrl, admin.cookie);
  expect(served.status).toBe(200);
  expect(served.headers.get("content-type")).toBe("image/jpeg");
  expect(served.headers.get("cache-control")).toBe("private, max-age=300");
  expect((await sharp(served.bytes).metadata()).width).toBe(512);
  expect((await sharp((await get(`${firstUrl}?size=small`, admin.cookie)).bytes).metadata()).width).toBe(128);

  const list = await get(`/api/v1/students?branchId=${home.id}`, admin.cookie);
  expect(list.json.data.students[0].photoUrl).toBe(`${firstUrl}?size=small`);
  expect(JSON.stringify(list.json)).not.toContain("aleemaan/photos");

  const second = await put(path, admin.cookie, await jpeg("#aa3333"));
  expect(second.status).toBe(201);
  expect(second.json.data.photoUrl).not.toBe(firstUrl);
  expect((await get(firstUrl, admin.cookie)).status).toBe(404);
  expect(await db.profilePhoto.count()).toBe(1);

  expect((await api(path, { method: "DELETE", cookie: admin.cookie })).status).toBe(200);
  expect((await get(second.json.data.photoUrl, admin.cookie)).status).toBe(404);
  expect((await api(path, { method: "DELETE", cookie: admin.cookie })).status).toBe(200);
  expect(await db.auditLog.count({ where: { action: "PHOTO_SET", targetId: w.student.id } })).toBe(2);
  expect(await db.auditLog.count({ where: { action: "PHOTO_REMOVED", targetId: w.student.id } })).toBe(1);
});

test("a pupil: the class teacher while the branch lets them, and nobody who may not see the pupil", async () => {
  const w = await resultsWorld(home.id, "mine");
  const t = await staffMember();
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: t.record.id } });
  const stranger = await staffMember("Nobody");
  const elsewhere = await asRole(Role.ADMIN, other.id);
  const path = `/api/v1/students/${w.student.id}/photo`;

  const set = await put(path, t.cookie);
  expect(set.status, set.text).toBe(201);
  const url = set.json.data.photoUrl as string;
  for (const outsider of [stranger, elsewhere]) {
    expect((await put(path, outsider.cookie)).status).toBe(404);
    expect((await get(url, outsider.cookie)).status).toBe(404);
    expect((await api(path, { method: "DELETE", cookie: outsider.cookie })).status).toBe(404);
  }
  expect((await get(url)).status).toBe(401);
  expect((await put(path, undefined)).status).toBe(401);

  await db.settingValue.create({
    data: { scope: "BRANCH", branchId: home.id, key: "classTeacher.editPupils", value: false, status: "APPROVED" },
  });
  expect((await put(path, t.cookie)).status).toBe(403);
  expect((await get(url, t.cookie)).status).toBe(200);
  expect(await db.profilePhoto.count()).toBe(1);
});

test("staff: their own and an administrator's to change, a colleague's only to see, another branch's neither", async () => {
  const me = await staffMember("Tola");
  const colleague = await staffMember("Sade");
  const admin = await asRole(Role.ADMIN);
  const elsewhere = await asRole(Role.ADMIN, other.id);
  const path = `/api/v1/staff/${me.record.id}/photo`;

  const set = await put(path, me.cookie);
  expect(set.status, set.text).toBe(201);
  const url = set.json.data.photoUrl as string;
  expect((await get(url, colleague.cookie)).status).toBe(200);
  expect((await put(path, colleague.cookie)).status).toBe(403);
  expect((await put(path, elsewhere.cookie)).status).toBe(404);
  expect((await get(url, elsewhere.cookie)).status).toBe(404);
  expect((await put(path, admin.cookie)).status).toBe(201);
  const list = await get(`/api/v1/staff?branchId=${home.id}`, admin.cookie);
  expect((list.json.data.staff as { id: string; photoUrl: string | null }[]).find((p) => p.id === me.record.id)?.photoUrl).toContain(
    "/api/v1/photos/",
  );
});

test("a guardian: administrators who may change the guardian; teachers neither change nor see it", async () => {
  const admin = await asRole(Role.ADMIN);
  const t = await staffMember();
  const w = await resultsWorld(home.id, "mine");
  const guardian = await db.guardian.create({ data: { name: "Mama Amina", phone: "08030000000", phoneKey: "8030000000" } });
  await db.studentGuardian.create({ data: { branchId: home.id, studentId: w.student.id, guardianId: guardian.id, isMain: true } });
  const path = `/api/v1/guardians/${guardian.id}/photo`;

  const set = await put(path, admin.cookie);
  expect(set.status, set.text).toBe(201);
  expect((await put(path, t.cookie)).status).toBe(403);
  expect((await get(set.json.data.photoUrl, t.cookie)).status).toBe(404);
  expect((await put(path, (await asRole(Role.ADMIN, other.id)).cookie)).status).toBe(404);
  const detail = await get(`/api/v1/guardians/${guardian.id}`, admin.cookie);
  expect(detail.json.data.photoUrl).toBe(set.json.data.photoUrl);
});

test("a hostile or wrong upload stores nothing", async () => {
  const w = await resultsWorld(home.id, "mine");
  const admin = await asRole(Role.ADMIN);
  const path = `/api/v1/students/${w.student.id}/photo`;
  const code = async (data: FormData) => (await api(path, { method: "POST", cookie: admin.cookie, form: data })).status;
  expect(await code(form(Buffer.from("<svg onload=alert(1)>")))).toBe(400);
  expect(await code(form(await jpeg(), "picture"))).toBe(400);
  expect(await code(form(Buffer.alloc(4 * 1024 * 1024 + 100 * 1024)))).toBe(413);
  expect((await api(path, { method: "POST", cookie: admin.cookie, body: { file: "x" } })).status).toBe(415);
  expect((await api(path, { method: "POST", cookie: admin.cookie, form: form(await jpeg()), origin: "https://evil.example" })).status).toBe(
    403,
  );
  expect(await db.profilePhoto.count()).toBe(0);
});

test("the family portal shows a child's photograph to their own sign-in only", async () => {
  const mine = await resultsWorld(home.id, "mine");
  const theirs = await resultsWorld(home.id, "their", true);
  await db.branch.update({ where: { id: home.id }, data: { parentLoginEnabled: true, legacyPortalSecrets: true } });
  await db.studentRecord.update({ where: { id: mine.student.id }, data: { guardianName: "Mama Amina", guardianPhone: "08031234567" } });
  const admin = await asRole(Role.ADMIN);
  for (const w of [mine, theirs]) expect((await put(`/api/v1/students/${w.student.id}/photo`, admin.cookie)).status).toBe(201);

  const signed = await api("/api/v1/portal/session", { body: { admissionNo: mine.student.admissionNo, secret: "08031234567" } });
  expect(signed.status, signed.text).toBe(200);
  const cookie = signed.setCookies.map((c) => c.split(";")[0]).join("; ");
  const photo = (id: string, c?: string) => get(`/api/v1/portal/students/${id}/photo`, c);
  expect((await photo(mine.student.id, cookie)).status).toBe(200);
  expect((await photo(theirs.student.id, cookie)).status).toBe(403);
  expect((await photo(mine.student.id)).status).toBe(401);
  const overview = await get(`/api/v1/portal/students/${mine.student.id}/overview`, cookie);
  expect(overview.json.data.hasPhoto).toBe(true);
});
