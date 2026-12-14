import { db } from "./db";

/// Every branch without one gets a session with a current term (task 0186: an access code is made for a term, and none can be made without it).
export async function seedCurrentTerms() {
  for (const branch of await db.branch.findMany({ where: { periods: { none: { isCurrent: true } } }, select: { id: true } })) {
    const session = await db.academicSession.create({
      data: {
        branchId: branch.id,
        label: "2026/2027",
        startDate: new Date("2026-09-01"),
        endDate: new Date("2027-07-31"),
        status: "ACTIVE",
      },
    });
    await db.academicPeriod.create({
      data: {
        branchId: branch.id,
        sessionId: session.id,
        ordinal: 1,
        label: "1st Term",
        startDate: new Date("2026-09-01"),
        isCurrent: true,
      },
    });
  }
}

/// The school moves to its next term: a new one is made current, the old one is not (what Academics does).
export async function nextTerm(branchId: string, label = "2nd Term", ordinal = 2) {
  const old = await db.academicPeriod.findFirstOrThrow({ where: { branchId, isCurrent: true } });
  await db.academicPeriod.updateMany({ where: { branchId }, data: { isCurrent: false } });
  const period = await db.academicPeriod.create({
    data: { branchId, sessionId: old.sessionId, ordinal, label, startDate: new Date("2027-01-10"), isCurrent: true },
  });
  return { old, period };
}
