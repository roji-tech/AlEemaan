import { randomBytes } from "node:crypto";
import { Prisma, SettingScope, SettingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adminScope, mayAdminister, resolveBranchRole } from "@/lib/auth/branch-access";
import { defaultStampOf } from "@/lib/signatures/default-stamp";
import { processSignature, SignatureRejectedError } from "@/lib/signatures/image";
import { readSettings, type CardSignatures, type SignatureKind, type SignatureSettings } from "@/lib/signatures/rules";
import { getImageStore, StorageError, StorageNotConfiguredError, STORE_NAMES, type ImageStore, type StoreName } from "@/lib/storage";
import { SCHOOL } from "@/schools";

// Signature and stamp images (task 0146). The school's two (principal, stamp) are an administrator's to set; a class teacher's signature only that teacher's, though an administrator
// may remove it. The bytes never get an address of their own: a card that may be signed carries them inside it. A report card must never fail because of them.

const KEY = "report.signatures";
const MAX_STORED = 2 * 1024 * 1024;

export type SignatureFail = { ok: false; status: 400 | 403 | 404 | 413 | 502 | 503; code: string; message: string };
const fail = (status: SignatureFail["status"], code: string, message: string): SignatureFail => ({ ok: false, status, code, message });
const NOT_FOUND = fail(404, "NOT_FOUND", "Not found");
const NO_STORE = fail(503, "STORAGE_NOT_CONFIGURED", "Picture storage is not set up on this server.");

function storeOrNull(which?: string): ImageStore | null {
  if (which !== undefined && !(STORE_NAMES as readonly string[]).includes(which)) return null;
  try {
    return getImageStore(which as StoreName | undefined);
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) return null;
    throw error;
  }
}

type Row = { id: string; store: string; storageKey: string };

// A picture never changes under its id (a new upload is a new id), so what has been read is kept for the life of the server process, a few of them.
const kept = new Map<string, string>();
const KEEP = 60;

async function dataUri(row: Row): Promise<string | null> {
  const known = kept.get(row.id);
  if (known) return known;
  const stored = await storeOrNull(row.store)?.get(row.storageKey, MAX_STORED);
  if (!stored) return null;
  const uri = `data:image/png;base64,${Buffer.from(stored.bytes).toString("base64")}`;
  if (kept.size >= KEEP) kept.delete(kept.keys().next().value!);
  kept.set(row.id, uri);
  return uri;
}

/// Removes a file whose row is gone. Best effort.
export async function dropSignatureFiles(rows: readonly { store: string; storageKey: string }[]): Promise<void> {
  for (const row of rows) {
    try {
      const store = storeOrNull(row.store);
      if (!store) throw new Error("store not configured");
      await store.remove(row.storageKey);
    } catch (error) {
      console.error("signatures: a replaced or removed picture was left in the store", String((error as Error)?.name));
    }
  }
}

export async function signatureSettingsOf(branchId: string): Promise<SignatureSettings> {
  const row = await prisma.settingValue.findUnique({
    where: { scope_branchId_key: { scope: SettingScope.BRANCH, branchId, key: KEY } },
    select: { value: true },
  });
  return readSettings(row?.value);
}

export async function saveSignatureSettings(
  branchId: string,
  patch: Partial<SignatureSettings>,
  actorUserId: string,
): Promise<SignatureSettings> {
  return prisma.$transaction(async (tx) => {
    const where = { scope_branchId_key: { scope: SettingScope.BRANCH, branchId, key: KEY } };
    const row = await tx.settingValue.findUnique({ where, select: { value: true } });
    const before = readSettings(row?.value);
    const after = { ...before, ...patch };
    if (JSON.stringify(after) === JSON.stringify(before)) return before;
    const value = after as unknown as Prisma.InputJsonValue;
    await tx.settingValue.upsert({
      where,
      create: { scope: SettingScope.BRANCH, branchId, key: KEY, value, status: SettingStatus.APPROVED },
      update: { value, status: SettingStatus.APPROVED },
    });
    await tx.settingAudit.create({
      data: {
        settingKey: KEY,
        scope: SettingScope.BRANCH,
        branchId,
        actorUserId,
        oldValue: before as unknown as Prisma.InputJsonValue,
        newValue: value,
        action: "CHANGED",
      },
    });
    return after;
  });
}

const slotOf = (kind: SignatureKind, branchId: string, staffId: string | null) => `${kind}:${kind === "TEACHER" ? staffId : branchId}`;

/// The image in one place, for the screen that manages it.
async function imageIn(slot: string): Promise<string | null> {
  try {
    const row = await prisma.reportSignature.findUnique({ where: { slot }, select: { id: true, store: true, storageKey: true } });
    return row ? await dataUri(row) : null;
  } catch (error) {
    console.error("signatures: a picture could not be read", String((error as Error)?.name));
    return null;
  }
}

export const schoolSignatures = async (branchId: string) => ({
  principal: await imageIn(slotOf("PRINCIPAL", branchId, null)),
  stamp: await imageIn(slotOf("STAMP", branchId, null)),
});

async function put(input: {
  userId: string;
  kind: SignatureKind;
  branchId: string;
  staffId: string | null;
  bytes: Uint8Array;
}): Promise<{ ok: true; src: string } | SignatureFail> {
  const { userId, kind, branchId, staffId } = input;
  const store = storeOrNull();
  if (!store) return NO_STORE;
  let picture;
  try {
    picture = await processSignature(input.bytes, kind === "STAMP" ? "square" : "wide");
  } catch (error) {
    if (error instanceof SignatureRejectedError) return fail(error.status, "PICTURE_REJECTED", error.message);
    throw error;
  }
  const id = `sig_${randomBytes(16).toString("hex")}`;
  const file = { store: store.name, storageKey: `${SCHOOL.id}/signatures/${id}.png` };
  try {
    await store.put(file.storageKey, picture.png, "image/png");
  } catch (error) {
    if (error instanceof StorageError) {
      console.error("signatures: could not store a picture", error.message);
      return fail(502, "STORAGE_FAILED", "The picture could not be saved. Try again in a moment.");
    }
    throw error;
  }
  const slot = slotOf(kind, branchId, staffId);
  let previous: { store: string; storageKey: string } | null = null;
  try {
    previous = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`signature:${slot}`}::text))`;
      const old = await tx.reportSignature.findUnique({ where: { slot }, select: { id: true, store: true, storageKey: true } });
      if (old) await tx.reportSignature.delete({ where: { id: old.id } });
      await tx.reportSignature.create({
        data: {
          id,
          slot,
          kind,
          branchId,
          staffId,
          ...file,
          width: picture.width,
          height: picture.height,
          bytes: picture.png.byteLength,
          uploadedById: userId,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: "SIGNATURE_SET",
          targetType: kind === "TEACHER" ? "StaffRecord" : "Branch",
          targetId: kind === "TEACHER" ? staffId! : branchId,
          afterValue: { kind, signatureId: id, replaced: !!old },
        },
      });
      return old;
    });
  } catch (error) {
    await dropSignatureFiles([file]);
    throw error;
  }
  if (previous) await dropSignatureFiles([previous]);
  return { ok: true, src: `data:image/png;base64,${Buffer.from(picture.png).toString("base64")}` };
}

async function take(userId: string, kind: SignatureKind, branchId: string, staffId: string | null): Promise<void> {
  const slot = slotOf(kind, branchId, staffId);
  const gone = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`signature:${slot}`}::text))`;
    const old = await tx.reportSignature.findUnique({ where: { slot }, select: { id: true, store: true, storageKey: true } });
    if (!old) return null;
    await tx.reportSignature.delete({ where: { id: old.id } });
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action: "SIGNATURE_REMOVED",
        targetType: kind === "TEACHER" ? "StaffRecord" : "Branch",
        targetId: kind === "TEACHER" ? staffId! : branchId,
        beforeValue: { kind, signatureId: old.id },
      },
    });
    return old;
  });
  if (gone) await dropSignatureFiles([gone]);
}

/// The principal's signature or the stamp. The route has already checked that the caller administers the branch.
export const setSchoolSignature = (userId: string, branchId: string, kind: "PRINCIPAL" | "STAMP", bytes: Uint8Array) =>
  put({ userId, kind, branchId, staffId: null, bytes });
export const removeSchoolSignature = (userId: string, branchId: string, kind: "PRINCIPAL" | "STAMP") => take(userId, kind, branchId, null);

/// What this person may do about a member of staff's signature; `null` when they may not know of it (the same answer as an unknown id). Only the member of staff may put a signature
/// there: nobody signs for another.
async function teacherAccess(userId: string, staffId: string) {
  const record = await prisma.staffRecord.findUnique({
    where: { id: staffId },
    select: { branchId: true, userId: true, archivedAt: true },
  });
  if (!record || record.branchId === null) return null;
  const own = record.userId === userId && (await resolveBranchRole(userId, record.branchId)) !== null;
  const administers = mayAdminister(await adminScope(userId), record.branchId);
  if (!own && !administers) return null;
  return { branchId: record.branchId, upload: own && record.archivedAt === null };
}

export async function teacherSignature(userId: string, staffId: string) {
  const access = await teacherAccess(userId, staffId);
  if (!access) return NOT_FOUND;
  return { ok: true as const, src: await imageIn(slotOf("TEACHER", access.branchId, staffId)), mayUpload: access.upload };
}

export async function setTeacherSignature(userId: string, staffId: string, bytes: Uint8Array) {
  const access = await teacherAccess(userId, staffId);
  if (!access) return NOT_FOUND;
  if (!access.upload) return fail(403, "FORBIDDEN", "Only the member of staff may upload their own signature.");
  return put({ userId, kind: "TEACHER", branchId: access.branchId, staffId, bytes });
}

export async function removeTeacherSignature(userId: string, staffId: string): Promise<{ ok: true } | SignatureFail> {
  const access = await teacherAccess(userId, staffId);
  if (!access) return NOT_FOUND;
  await take(userId, "TEACHER", access.branchId, staffId);
  return { ok: true };
}

/// The staff records of this person that may sign a report card: where they are a class teacher, or teaching staff.
export async function signingRecords(userId: string) {
  try {
    const records = await prisma.staffRecord.findMany({
      where: {
        userId,
        archivedAt: null,
        branchId: { not: null },
        OR: [
          { category: "TEACHING" },
          { teacherOfArms: { some: { archivedAt: null } } },
          { coTeacherOfArms: { some: { classArm: { archivedAt: null } } } },
        ],
      },
      select: { id: true, branch: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });
    return records.map((r) => ({ staffId: r.id, school: r.branch!.name }));
  } catch (error) {
    console.error("signatures: staff records could not be listed", String((error as Error)?.name));
    return [];
  }
}

/// What a card carries: only when the school's switch is on. A branch that has uploaded no stamp prints the school's own default stamp (task 0178), if this school has one (task 0196); one that has uploaded a stamp prints that, and
/// if that picture cannot be read the card is printed without a stamp rather than with the wrong one. Whether the card may be signed at all (published, current session) is the card builder's question.
/// `preview`: an administrator's look at results that are not published yet. It carries the stamp alone, and only while the school asks (task 0181): nobody's signature goes on it.
export async function signaturesForCard(branchId: string, classTeacherId: string | null, preview = false): Promise<CardSignatures | null> {
  try {
    const settings = await signatureSettingsOf(branchId);
    if (!settings.enabled) return null;
    if (preview && !(settings.stampEnabled && settings.stampOnPreview)) return null;
    const slots = [slotOf("PRINCIPAL", branchId, null), slotOf("STAMP", branchId, null)];
    if (classTeacherId) slots.push(slotOf("TEACHER", branchId, classTeacherId));
    const rows = await prisma.reportSignature.findMany({
      where: { branchId, slot: { in: slots } },
      select: { id: true, kind: true, store: true, storageKey: true },
    });
    const of = async (kind: SignatureKind, size: number) => {
      const row = rows.find((r) => r.kind === kind);
      const src = row ? await dataUri(row) : null;
      return src ? { src, size } : null;
    };
    const ownStamp = defaultStampOf(SCHOOL.id);
    return {
      principal: preview ? null : await of("PRINCIPAL", settings.principal),
      stamp: !settings.stampEnabled
        ? null
        : rows.some((r) => r.kind === "STAMP")
          ? await of("STAMP", settings.stamp)
          : ownStamp
            ? { src: ownStamp, size: settings.stamp }
            : null,
      teacher: preview ? null : await of("TEACHER", settings.teacher),
      stampPosition: settings.stampPosition,
    };
  } catch (error) {
    // Before the migration has run, or a store that does not answer: the card prints with lines to sign on.
    console.error("signatures: a card was drawn without them", String((error as Error)?.name));
    return null;
  }
}
