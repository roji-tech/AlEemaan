import { test, expect } from "@playwright/test";
import { codeOpens, codeStatusOf } from "@/lib/portal/code-term";
import { DEFAULT_PORTAL_ACCESS, resolvePortalAccess } from "@/lib/portal/access";
import { signPortalSession, verifyPortalSession, type PortalSessionPayload } from "@/lib/portal/auth";

// Task 0186: the term rule of an access code, and the past-results setting.

const terms = new Map([
  ["a", { id: "a2", label: "2nd Term 2026/2027" }],
  ["b", { id: "b2", label: "2nd Term 2026/2027" }],
]);

test("a code opens a child only while the branch's current term is one it was made for", () => {
  expect(codeOpens(["a2", "b2"], "b2")).toBe(true);
  expect(codeOpens(["a1"], "a2")).toBe(false);
  expect(codeOpens([], "a2")).toBe(false);
  expect(codeOpens([null], undefined)).toBe(false); // a branch with no current term opens nothing
});

test("as a screen says it: none, current, partly, ended", () => {
  expect(codeStatusOf(false, [], ["a"], terms)).toEqual({ state: "NONE", term: null });
  expect(codeStatusOf(true, ["a2", "b2"], ["a", "b", "a"], terms)).toEqual({ state: "CURRENT", term: "2nd Term 2026/2027" });
  expect(codeStatusOf(true, ["a2"], ["a", "b"], terms).state).toBe("PARTLY");
  expect(codeStatusOf(true, ["a1"], ["a"], terms)).toEqual({ state: "ENDED", term: null });
  expect(codeStatusOf(true, ["a2"], [], terms).state).toBe("ENDED"); // no child: it opens nothing
});

test("past results are on unless a branch turns them off; an older stored setting reads as on", () => {
  expect(DEFAULT_PORTAL_ACCESS.pupil.pastResults).toBe(true);
  expect(DEFAULT_PORTAL_ACCESS.guardian.pastResults).toBe(true);
  expect(resolvePortalAccess({ guardian: { results: true } }).guardian.pastResults).toBe(true);
  expect(resolvePortalAccess({ guardian: { pastResults: false } }).guardian.pastResults).toBe(false);
});

// The session is rebuilt field by field when it is read: a field left out there is silently lost, and a code sign-in would then outlive its term.
test("a session keeps that it was opened by a code, and accepts no other value for it", () => {
  const now = Math.floor(Date.now() / 1000);
  const base: PortalSessionPayload = {
    actor: "PUPIL",
    primaryStudentId: "s1",
    allowedStudentIds: ["s1"],
    issuedAt: now,
    expiresAt: now + 60,
  };
  expect(verifyPortalSession(signPortalSession({ ...base, byCode: true }))?.byCode).toBe(true);
  expect(verifyPortalSession(signPortalSession(base))).not.toHaveProperty("byCode");
  expect(verifyPortalSession(signPortalSession({ ...base, byCode: "yes" as unknown as true }))).toBeNull();
});
