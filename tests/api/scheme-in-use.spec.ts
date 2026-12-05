import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0158 over real HTTP. The maintainer's school archived the scheme its result templates named, and mark entry stopped. A scheme or grade scale in use is no longer archived; a branch scheme
// whose default place was taken comes back as a scheme that is not the default; refusals name the templates.

let home: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
});
const admin = async () => {
  const user = await createUser({});
  await db.membership.create({ data: { userId: user.id, branchId: home.id, role: Role.ADMIN } });
  return cookieHeader((await loginAs(user)).token!);
};
const SCHEMES = "/api/v1/academics/assessment-schemes";
const SCALES = "/api/v1/academics/grade-scales";
const post = (path: string, cookie: string) => api(path, { method: "POST", cookie, body: {} });
const listed = async (path: string, cookie: string, key: "schemes" | "scales", id: string) => {
  const res = await api(`${path}?branchId=${home.id}&includeArchived=true`, { cookie });
  return res.json.data[key].find((x: { id: string }) => x.id === id);
};
const scheme = (name: string, extra: { hosted?: boolean; archivedAt?: Date; supersedesId?: string; version?: number } = {}) =>
  db.assessmentScheme.create({ data: { branchId: home.id, name, totalMax: 100, examMax: 60, ...extra } });
const template = (name: string, data: { schemeId?: string; gradeScaleId?: string; archivedAt?: Date }) =>
  db.resultTemplate.create({ data: { branchId: home.id, name, ...data } });

test("a scheme a live template uses is not archived, by name; through an older version too; freed once the template lets go", async () => {
  const cookie = await admin();
  const v1 = await scheme("Old version", { archivedAt: new Date() });
  const v2 = await scheme("In use", { supersedesId: v1.id, version: 2 });
  const card = await template("Basic card", { schemeId: v1.id }); // names the older version: it follows the newer one
  await template("Long gone", { schemeId: v2.id, archivedAt: new Date() }); // an archived template does not hold it

  expect(await listed(SCHEMES, cookie, "schemes", v2.id)).toMatchObject({ usedByTemplates: ["Basic card"], namedByTemplate: true });
  expect(await listed(SCHEMES, cookie, "schemes", v1.id)).toMatchObject({ usedByTemplates: [] });

  const refused = await post(`${SCHEMES}/${v2.id}/archive`, cookie);
  expect(refused.status, refused.text).toBe(409);
  expect(refused.json.error.message).toContain('"Basic card"');
  expect(refused.json.error.message).not.toContain("Long gone");
  expect((await db.assessmentScheme.findUniqueOrThrow({ where: { id: v2.id } })).archivedAt).toBeNull();
  expect(await db.auditLog.count({ where: { action: "ASSESSMENT_SCHEME_ARCHIVED" } })).toBe(0);

  await db.resultTemplate.update({ where: { id: card.id }, data: { schemeId: null } });
  expect((await post(`${SCHEMES}/${v2.id}/archive`, cookie)).status).toBe(200);
  expect((await post(`${SCHEMES}/${v2.id}/archive`, cookie)).status).toBe(200); // safe to repeat
  expect(await db.auditLog.count({ where: { action: "ASSESSMENT_SCHEME_ARCHIVED" } })).toBe(1);
});

test("an archived branch scheme comes back beside the current default, not as the default, and marks can be entered again", async () => {
  const cookie = await admin();
  const w = await resultsWorld(home.id);
  // The state the school was in: the template names an archived scheme and another one is the default.
  await db.assessmentScheme.update({ where: { id: w.scheme.id }, data: { archivedAt: new Date() } });
  const current = await scheme("Current default");
  const card = await template("Basic card", { schemeId: w.scheme.id });
  await db.resultTemplateClass.create({ data: { branchId: home.id, templateId: card.id, classGroupId: w.group.id } });
  const templates = () => api(`/api/v1/results/templates?branchId=${home.id}`, { cookie });
  const shown = async () => (await templates()).json.data.templates.find((t: { id: string }) => t.id === card.id).scheme;
  expect(await shown()).toMatchObject({ archived: true });

  const sheet = () =>
    api("/api/v1/academics/result-sheets", {
      method: "PUT",
      cookie,
      body: {
        periodId: w.period.id,
        classArmId: w.arm.id,
        subjectId: w.subject.id,
        entries: [{ studentId: w.student.id, parts: { "Test 1": 10, "Test 2": 10 }, exam: 40 }],
      },
    });
  const blocked = await sheet();
  expect(blocked.status).toBe(409);
  expect(blocked.json.error.message).toContain(`("${w.scheme.name}")`);
  expect(blocked.json.error.message).toMatch(/Restore it/);

  const back = await post(`${SCHEMES}/${w.scheme.id}/restore`, cookie);
  expect(back.status, back.text).toBe(200);
  expect(back.json.data.scheme).toMatchObject({ archived: false, hosted: true });
  expect(await db.assessmentScheme.findUniqueOrThrow({ where: { id: current.id } })).toMatchObject({ hosted: false, archivedAt: null });
  expect(await shown()).toMatchObject({ id: w.scheme.id, archived: false });
  const saved = await sheet();
  expect(saved.status, saved.text).toBe(200);
  expect(await db.result.findFirstOrThrow({ where: { studentId: w.student.id } })).toMatchObject({ schemeId: w.scheme.id });
});

test("delete names the templates that hold a scheme, live or archived", async () => {
  const cookie = await admin();
  const s = await scheme("Held");
  const card = await template("Card A", { schemeId: s.id });
  const del = () => api(`${SCHEMES}/${s.id}`, { method: "DELETE", cookie });
  expect((await del()).json.error.message).toMatch(/report-card template uses this scheme \("Card A"\).*Results > Templates/);
  await db.resultTemplate.update({ where: { id: card.id }, data: { archivedAt: new Date() } });
  const kept = await del();
  expect(kept.status).toBe(409);
  expect(kept.json.error.message).toMatch(/\("Card A", archived\)/);
  expect(kept.json.error.message).not.toMatch(/Archive it instead/);
  expect(await db.assessmentScheme.count({ where: { id: s.id } })).toBe(1);
});

test("a grade scale a template or a class grades on is not archived", async () => {
  const cookie = await admin();
  const w = await resultsWorld(home.id);
  const scale = await db.gradeScale.create({ data: { branchId: home.id, name: "Other scale" } });
  const card = await template("Scale card", { gradeScaleId: scale.id });
  await db.classGradeScale.create({ data: { branchId: home.id, classGroupId: w.group.id, gradeScaleId: scale.id } });
  expect(await listed(SCALES, cookie, "scales", scale.id)).toMatchObject({
    usedByTemplates: ["Scale card"],
    usedByClasses: [w.group.name],
  });
  const refused = await post(`${SCALES}/${scale.id}/archive`, cookie);
  expect(refused.status, refused.text).toBe(409);
  expect(refused.json.error.message).toContain('"Scale card"');
  expect(refused.json.error.message).toContain(`"${w.group.name}"`);

  await db.resultTemplate.update({ where: { id: card.id }, data: { gradeScaleId: null } });
  expect((await post(`${SCALES}/${scale.id}/archive`, cookie)).status).toBe(409); // the class still does
  await db.classGradeScale.deleteMany({ where: { branchId: home.id } });
  expect((await post(`${SCALES}/${scale.id}/archive`, cookie)).status).toBe(200);
});
