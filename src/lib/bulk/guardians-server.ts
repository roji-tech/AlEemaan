import { adminScope } from "@/lib/auth/branch-access";
import { findOrCreateGuardian, linkGuardian } from "@/lib/guardians/service";
import type { Problem } from "./types";
import { guardianEntity, guardianKeyOf, relationshipOf, type GuardianRow } from "./guardians";
import { BulkChangedError, type CheckedRow, type ServerKind, type Tx } from "./server";

// The server half of the guardian kind (task 0190): what only the database knows (each admission number is a live pupil of the chosen branch) and the save. The save is what the single forms
// do, so there is one set of rules: the guardian with that phone (or e-mail) and name in the administrator's reach is reused or made (`findOrCreateGuardian`), then linked to the pupil
// (`linkGuardian`: the first guardian of a pupil is the main contact unless a row says so; a block is never lifted; the pupil's own guardian columns follow). Audited like the single forms.
// A row with no admission number (task 0195) only makes or finds the guardian; a NEW one is registered to the chosen branch (`registeredBranchId`), so that branch's administrators can see and
// connect them while they have no pupil.

export type GuardianBulkCtx = { branchId: string };

const noPupil = (admissionNo: string) =>
  `There is no pupil with admission number ${admissionNo} in this branch. For a pupil of another branch, import again with that branch chosen.`;

type PupilRef = { id: string; admissionNo: string; archivedAt: Date | null; firstName: string; lastName: string };

/// The pupils of the branch the rows name, by lower-case admission number. Looked up in pieces so a long file is not one huge query.
async function pupilsOf(db: Tx, branchId: string, rows: CheckedRow<GuardianRow>[]): Promise<Map<string, PupilRef>> {
  const wanted = [...new Set(rows.flatMap((r) => (r.row.admissionNo ? [r.row.admissionNo] : [])))];
  const found = new Map<string, PupilRef>();
  for (let i = 0; i < wanted.length; i += 100) {
    const piece = wanted.slice(i, i + 100);
    const pupils = await db.studentRecord.findMany({
      where: { branchId, OR: piece.map((admissionNo) => ({ admissionNo: { equals: admissionNo, mode: "insensitive" as const } })) },
      select: { id: true, admissionNo: true, archivedAt: true, firstName: true, lastName: true },
    });
    for (const p of pupils) found.set(p.admissionNo.toLowerCase(), p);
  }
  return found;
}

export const guardianKind: ServerKind<GuardianRow, GuardianBulkCtx> = {
  entity: guardianEntity,
  auditAction: "GUARDIAN_BULK_IMPORTED",
  auditDetail: (ctx) => ({ branchId: ctx.branchId }),
  async check(db, rows, ctx) {
    const found = new Map<number, Problem[]>();
    const pupils = await pupilsOf(db, ctx.branchId, rows);
    for (const { line, row } of rows) {
      if (!row.admissionNo) continue; // a guardian with no pupil yet has nothing to look up
      const pupil = pupils.get(row.admissionNo.toLowerCase());
      if (!pupil) found.set(line, [{ column: "admissionNo", message: noPupil(row.admissionNo) }]);
      else if (pupil.archivedAt)
        found.set(line, [
          { column: "admissionNo", message: `Restore ${pupil.firstName} ${pupil.lastName} before changing their guardians.` },
        ]);
    }
    return found;
  },
  async save(tx, rows, ctx, actorUserId) {
    const scope = await adminScope(actorUserId);
    const pupils = await pupilsOf(tx, ctx.branchId, rows);
    const guardians = new Map<string, string>(); // who a row's guardian is -> the record, so a guardian on several rows is looked up once
    for (const { row } of rows) {
      const pupil = row.admissionNo ? pupils.get(row.admissionNo.toLowerCase()) : undefined;
      // Checked a moment ago in this same transaction: a miss now means the data changed underneath.
      if (row.admissionNo && (!pupil || pupil.archivedAt)) throw new BulkChangedError();
      const key = guardianKeyOf(row);
      let guardianId = guardians.get(key);
      if (!guardianId) {
        guardianId = (
          await findOrCreateGuardian(
            tx,
            scope,
            { name: row.name, phone: row.phone ?? null, email: row.email ?? null },
            actorUserId,
            // Only a guardian who is made without a pupil on this row belongs to the branch; one made for a pupil belongs wherever that pupil is.
            pupil ? undefined : ctx.branchId,
          )
        ).id;
        guardians.set(key, guardianId);
      }
      if (!pupil) continue; // no pupil on this row: the guardian is made (or found), nothing to link yet
      const words = row.relationship ? relationshipOf(row.relationship) : null;
      const main = row.main === true ? true : undefined;
      // A pupil already linked to this guardian is left as it is unless the row says something new, as when pupils are linked one by one.
      const linked = await tx.studentGuardian.findUnique({
        where: { studentId_guardianId: { studentId: pupil.id, guardianId } },
        select: { id: true },
      });
      if (linked && !words && !main) continue;
      await linkGuardian(tx, {
        studentId: pupil.id,
        branchId: ctx.branchId,
        guardianId,
        ...(words ? { relationship: words.relationship, relationshipNote: words.relationshipNote } : {}),
        isMain: main,
        actorUserId,
      });
    }
  },
};
