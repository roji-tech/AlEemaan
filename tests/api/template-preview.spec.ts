import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0160 over real HTTP: report card templates with empty scores, for administrators of the branch; school templates for superadmins.

let home: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
});
const as = async (role: Role, superAdmin = false) => cookieHeader((await loginAs(await createUser({ role, superAdmin }))).token!);
const BRANCH = "/api/v1/results/templates/preview";
const SCHOOL = "/api/v1/school-templates/preview";

test("a template previews with its class's subjects and marks, and no pupil or score", async () => {
  const admin = await as(Role.ADMIN);
  const w = await resultsWorld(home.id);
  const template = await db.resultTemplate.create({ data: { branchId: home.id, name: "Basic card", layoutCode: "BASIC" } });
  await db.resultTemplateClass.create({ data: { branchId: home.id, templateId: template.id, classGroupId: w.group.id } });

  const res = await api(`${BRANCH}?branchId=${home.id}&templateId=${template.id}`, { cookie: admin });
  expect(res.status, res.text).toBe(200);
  const [preview] = res.json.data.previews;
  expect(preview).toMatchObject({ name: "Basic card", classGroupId: w.group.id, notes: [] });
  expect(preview.card.layout.code).toBe("BASIC");
  expect(preview.card.subjects.map((s: { name: string }) => s.name)).toEqual([w.subject.name]);
  expect(preview.card.legend.map((l: { letter: string }) => l.letter)).toEqual(["F", "C", "A"]);
  expect(preview.card.student.name).toBe("Sample Pupil");
  expect(res.text).not.toContain(w.student.lastName);
  expect(res.text).not.toContain(w.student.admissionNo);
});

test("all templates at once; one with no class says its subjects are samples; an archived scheme is told", async () => {
  const admin = await as(Role.ADMIN);
  const old = await db.assessmentScheme.create({
    data: { branchId: home.id, name: "Old scheme", totalMax: 100, examMax: 60, archivedAt: new Date() },
  });
  const empty = await db.resultTemplate.create({ data: { branchId: home.id, name: "Nobody uses", schemeId: old.id } });
  await db.resultTemplate.create({ data: { branchId: home.id, name: "Put away", archivedAt: new Date() } });

  const res = await api(`${BRANCH}?branchId=${home.id}`, { cookie: admin });
  expect(res.status, res.text).toBe(200);
  const previews = res.json.data.previews as { templateId: string; name: string; notes: string[]; card: { subjects: unknown[] } }[];
  expect(previews.map((p) => p.name)).not.toContain("Put away");
  expect(previews.length).toBeGreaterThan(1);
  const one = previews.find((p) => p.templateId === empty.id)!;
  expect(one.notes.join(" ")).toContain("No class uses this template. The subjects are samples.");
  expect(one.notes.join(" ")).toContain("marks scheme is archived");
  expect(one.card.subjects.length).toBeGreaterThan(0);
});

test("who may: signed out 401; a teacher 403; unknown or another branch's template 404", async () => {
  const admin = await as(Role.ADMIN);
  const other = await db.branch.create({ data: { name: "Other", code: "OTH" } });
  const theirs = await db.resultTemplate.create({ data: { branchId: other.id, name: "Theirs" } });
  expect((await api(`${BRANCH}?branchId=${home.id}`)).status).toBe(401);
  expect((await api(`${BRANCH}?branchId=${home.id}`, { cookie: await as(Role.TEACHING_STAFF) })).status).toBe(403);
  expect((await api(`${BRANCH}?branchId=${home.id}&templateId=${theirs.id}`, { cookie: admin })).status).toBe(404);
  expect((await api(`${BRANCH}?branchId=${home.id}&templateId=nope`, { cookie: admin })).status).toBe(404);
  expect([403, 404]).toContain((await api(`${BRANCH}?branchId=${other.id}`, { cookie: admin })).status);
});

test("school templates: superadmin only, with the school template's own look, scheme, scale and traits", async () => {
  const superadmin = await as(Role.ADMIN, true);
  const master = await db.schoolResultTemplate.create({
    data: {
      name: "Whole school",
      layoutCode: "BASIC",
      definition: {
        scheme: { name: "S", totalMax: 50, examMax: 30, components: [{ name: "CA", maxScore: 20 }] },
        scale: null,
        groups: [{ key: "conduct", title: "Conduct", showSign: false, traits: [{ key: "neat", name: "Neatness" }] }],
      },
    },
  });
  const res = await api(`${SCHOOL}?templateId=${master.id}`, { cookie: superadmin });
  expect(res.status, res.text).toBe(200);
  const [preview] = res.json.data.previews;
  expect(preview.card.subjects[0]).toMatchObject({ max: 50, total: 0 });
  expect(preview.card.traits[0].title).toBe("Conduct");
  expect(preview.card.legend).toEqual([]);
  expect(preview.notes.join(" ")).toContain("its own grade scale");

  expect((await api(SCHOOL, { cookie: superadmin })).status).toBe(200);
  expect((await api(`${SCHOOL}?templateId=nope`, { cookie: superadmin })).status).toBe(404);
  expect((await api(SCHOOL)).status).toBe(401);
  expect((await api(SCHOOL, { cookie: await as(Role.ADMIN) })).status).toBe(403);
});
