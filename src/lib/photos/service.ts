import { randomBytes } from "node:crypto";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adminScope, branchIdsFor, mayAdminister, resolveBranchRole } from "@/lib/auth/branch-access";
import { guardianAuthority } from "@/lib/guardians/service";
import { PhotoRejectedError, processPhoto } from "@/lib/photos/image";
import { photoUrl } from "@/lib/photos/urls";
import { getImageStore, StorageError, StorageNotConfiguredError, STORE_NAMES, type ImageStore, type StoreName } from "@/lib/storage";
import { detailsEditor } from "@/lib/students/details";
import { pupilRestriction } from "@/lib/students/visibility";
import { SCHOOL } from "@/schools";

// Photographs of pupils, staff and guardians (task 0144). Optional everywhere. Who may SEE one is who may see the person; who may CHANGE one is:
//   pupil     an administrator of the branch, or the class teacher while the branch lets class teachers correct details (task 0142);
//   staff     an administrator of the record's branch (a superadmin for a record in no branch), or the person themself;
//   guardian  whoever may change the guardian's details (a superadmin, or an administrator of every branch their children are in). Only administrators see a guardian's.
// The browser is never given a storage address: `readPhoto` runs the person's own access check and the route streams the bytes.
// A list or a page must never fail because of photographs: `photoIdsFor` answers "none" if it cannot read them (including on a database that has not been migrated yet).

export type PhotoKind = "student" | "staff" | "guardian";
const COLUMN = { student: "studentId", staff: "staffId", guardian: "guardianId" } as const;
const TARGET = { student: "StudentRecord", staff: "StaffRecord", guardian: "Guardian" } as const;
const STAFF_ROLES: readonly Role[] = [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF];

export type PhotoFail = { ok: false; status: 400 | 403 | 404 | 413 | 502 | 503; code: string; message: string };
const fail = (status: PhotoFail["status"], code: string, message: string): PhotoFail => ({ ok: false, status, code, message });
const NOT_FOUND = fail(404, "NOT_FOUND", "Not found");
const FORBIDDEN = fail(403, "FORBIDDEN", "You cannot change this person's photo.");
const NO_STORE = fail(503, "STORAGE_NOT_CONFIGURED", "Photo storage is not set up on this server.");

/// What this person may do about that person's photograph; `null` when they may not even know there is one (the same answer as an unknown id). `change` is asked only when something is
/// about to change: a list asks for dozens of pictures, and seeing one must cost as little as possible.
export async function photoAccess(userId: string, kind: PhotoKind, id: string): Promise<{ change: () => Promise<boolean> } | null> {
  if (kind === "student") {
    const [visible, restriction] = await Promise.all([branchIdsFor(userId), pupilRestriction(userId)]);
    const pupil = await prisma.studentRecord.findFirst({
      where: { id, ...(visible === "all" ? {} : { branchId: { in: visible } }), ...(restriction ? { AND: [restriction] } : {}) },
      select: { id: true, branchId: true, archivedAt: true, isDraft: true },
    });
    if (!pupil) return null;
    return {
      change: async () => (await detailsEditor(userId, { ...pupil, archived: pupil.archivedAt !== null })) !== null,
    };
  }
  if (kind === "guardian") {
    const authority = await guardianAuthority(await adminScope(userId), id);
    return authority === "none" ? null : { change: async () => authority === "act" };
  }
  const record = await prisma.staffRecord.findUnique({ where: { id }, select: { branchId: true, userId: true } });
  if (!record) return null;
  const scope = await adminScope(userId);
  const administers = record.branchId === null ? scope.superAdmin : mayAdminister(scope, record.branchId);
  const role = record.branchId === null ? null : await resolveBranchRole(userId, record.branchId);
  const colleague = role !== null && STAFF_ROLES.includes(role);
  const own = record.userId === userId && (record.branchId === null || colleague);
  if (!administers && !own && !colleague) return null;
  return { change: async () => administers || own };
}

function storeOrNull(which?: string): ImageStore | null {
  if (which !== undefined && !(STORE_NAMES as readonly string[]).includes(which)) return null;
  try {
    return getImageStore(which as StoreName | undefined);
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) return null;
    throw error;
  }
}

/// Whether this deployment can keep photographs at all: a screen does not offer what would only be refused.
export const photosAvailable = () => storeOrNull() !== null;

/// Removes stored files that no row uses any more. Best effort: a store that fails leaves a file nobody can reach, and a log line.
export async function dropFiles(files: readonly { store: string; storageKey: string; thumbKey: string }[]): Promise<void> {
  for (const file of files) {
    try {
      if ((await prisma.profilePhoto.count({ where: { storageKey: file.storageKey } })) > 0) continue; // shared with another record
      const store = storeOrNull(file.store);
      if (!store) throw new Error("store not configured");
      await Promise.all([store.remove(file.storageKey), store.remove(file.thumbKey)]);
    } catch (error) {
      console.error("photos: a replaced or removed picture's files were left in the store", {
        store: file.store,
        error: String((error as Error)?.name),
      });
    }
  }
}

export async function setPhoto(input: {
  userId: string;
  kind: PhotoKind;
  id: string;
  bytes: Uint8Array;
}): Promise<{ ok: true; photoUrl: string } | PhotoFail> {
  const { userId, kind, id } = input;
  // 1. Who is asking, and may they. Nothing is decoded for a person who may not.
  const access = await photoAccess(userId, kind, id);
  if (!access) return NOT_FOUND;
  if (!(await access.change())) return FORBIDDEN;
  const store = storeOrNull();
  if (!store) return NO_STORE;

  // 2. Drawn again, then both files stored.
  let pictures;
  try {
    pictures = await processPhoto(input.bytes);
  } catch (error) {
    if (error instanceof PhotoRejectedError) return fail(error.status, "PHOTO_REJECTED", error.message);
    throw error;
  }
  const photoId = `pho_${randomBytes(16).toString("hex")}`;
  // The extension is part of the key: the Cloudinary store reads the format from it.
  const files = { store: store.name, storageKey: `${SCHOOL.id}/photos/${photoId}.jpg`, thumbKey: `${SCHOOL.id}/photos/${photoId}_s.jpg` };
  try {
    await store.put(files.storageKey, pictures.full, "image/jpeg");
    await store.put(files.thumbKey, pictures.small, "image/jpeg");
  } catch (error) {
    await dropFiles([files]);
    if (error instanceof StorageError) {
      console.error("photos: could not store a picture", error.message);
      return fail(502, "STORAGE_FAILED", "The photo could not be saved. Try again in a moment.");
    }
    throw error;
  }

  // 3. The row, replacing whatever was there. Two uploads for one person queue.
  let previous: { store: string; storageKey: string; thumbKey: string } | null = null;
  try {
    previous = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`photo:${kind}:${id}`}::text))`;
      const where = { [COLUMN[kind]]: id };
      const old = await tx.profilePhoto.findFirst({ where, select: { id: true, store: true, storageKey: true, thumbKey: true } });
      if (old) await tx.profilePhoto.delete({ where: { id: old.id } });
      await tx.profilePhoto.create({
        data: { id: photoId, [COLUMN[kind]]: id, ...files, bytes: pictures.full.byteLength, uploadedById: userId },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: "PHOTO_SET",
          targetType: TARGET[kind],
          targetId: id,
          afterValue: { photoId, replaced: !!old },
        },
      });
      return old;
    });
  } catch (error) {
    await dropFiles([files]);
    throw error;
  }
  if (previous) await dropFiles([previous]);
  return { ok: true, photoUrl: photoUrl(photoId) };
}

/// `removed`: whether there was one to remove.
export async function removePhoto(input: {
  userId: string;
  kind: PhotoKind;
  id: string;
}): Promise<{ ok: true; removed: boolean } | PhotoFail> {
  const { userId, kind, id } = input;
  const access = await photoAccess(userId, kind, id);
  if (!access) return NOT_FOUND;
  if (!(await access.change())) return FORBIDDEN;
  const gone = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`photo:${kind}:${id}`}::text))`;
    const old = await tx.profilePhoto.findFirst({
      where: { [COLUMN[kind]]: id },
      select: { id: true, store: true, storageKey: true, thumbKey: true },
    });
    if (!old) return null;
    await tx.profilePhoto.delete({ where: { id: old.id } });
    await tx.auditLog.create({
      data: { actorUserId: userId, action: "PHOTO_REMOVED", targetType: TARGET[kind], targetId: id, beforeValue: { photoId: old.id } },
    });
    return old;
  });
  if (gone) await dropFiles([gone]);
  return { ok: true, removed: gone !== null };
}

type Served = { ok: true; bytes: Uint8Array } | PhotoFail;

async function bytesOf(row: { store: string; storageKey: string; thumbKey: string }, size: "full" | "small"): Promise<Served> {
  const store = storeOrNull(row.store);
  if (!store) return NO_STORE;
  try {
    const stored = await store.get(size === "small" ? row.thumbKey : row.storageKey, 2 * 1024 * 1024);
    return stored ? { ok: true, bytes: stored.bytes } : NOT_FOUND;
  } catch (error) {
    if (error instanceof StorageError) return fail(502, "STORAGE_FAILED", "The photo could not be loaded.");
    throw error;
  }
}

/// A picture by its id, for a signed-in member of staff who may see the person. The same "Not found" for no picture and one they may not see.
export async function readPhoto(userId: string, photoId: string, size: "full" | "small"): Promise<Served> {
  const row = await prisma.profilePhoto.findUnique({ where: { id: photoId } });
  if (!row) return NOT_FOUND;
  const [kind, id] = row.studentId
    ? (["student", row.studentId] as const)
    : row.staffId
      ? (["staff", row.staffId] as const)
      : (["guardian", row.guardianId!] as const);
  if (!(await photoAccess(userId, kind, id))) return NOT_FOUND;
  return bytesOf(row, size);
}

/// A pupil's picture for the family portal; the caller has already checked that the portal session may see this pupil.
export async function readPupilPhotoForFamily(studentId: string): Promise<Served> {
  const row = await prisma.profilePhoto.findUnique({ where: { studentId } });
  return row ? bytesOf(row, "full") : NOT_FOUND;
}

/// Which of these people have a picture, and its id. Never throws: a page without pictures is better than no page.
export async function photoIdsFor(kind: PhotoKind, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  try {
    const rows = await prisma.profilePhoto.findMany({
      where: { [COLUMN[kind]]: { in: [...ids] } },
      select: { id: true, studentId: true, staffId: true, guardianId: true },
    });
    return new Map(rows.map((r) => [r[COLUMN[kind]] as string, r.id]));
  } catch (error) {
    console.error("photos: could not be listed", String((error as Error)?.name));
    return new Map();
  }
}

/// The same rows with `photoUrl` (the small copy) on each, or null.
export async function withPhotos<T extends object>(
  kind: PhotoKind,
  rows: readonly T[],
  idOf: (row: T) => string,
): Promise<(T & { photoUrl: string | null })[]> {
  const found = await photoIdsFor(kind, rows.map(idOf));
  return rows.map((row) => {
    const photoId = found.get(idOf(row));
    return { ...row, photoUrl: photoId ? photoUrl(photoId, "small") : null };
  });
}

/// One person's picture for their own page, or null.
export async function photoOf(kind: PhotoKind, id: string, size: "full" | "small" = "full"): Promise<string | null> {
  const photoId = (await photoIdsFor(kind, [id])).get(id);
  return photoId ? photoUrl(photoId, size) : null;
}

/// The signed-in person's own picture, from any of their staff records (the newest).
export async function ownPhoto(userId: string): Promise<string | null> {
  try {
    const row = await prisma.profilePhoto.findFirst({
      where: { staff: { userId, archivedAt: null } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return row ? photoUrl(row.id, "small") : null;
  } catch (error) {
    console.error("photos: could not be listed", String((error as Error)?.name));
    return null;
  }
}

/// A person added to another branch takes their picture along (task 0114): the new record points at the same files. Best effort, after the transfer.
export async function copyStaffPhoto(fromStaffId: string, toStaffId: string): Promise<void> {
  try {
    const row = await prisma.profilePhoto.findUnique({ where: { staffId: fromStaffId } });
    if (!row) return;
    await prisma.profilePhoto.create({
      data: {
        id: `pho_${randomBytes(16).toString("hex")}`,
        staffId: toStaffId,
        store: row.store,
        storageKey: row.storageKey,
        thumbKey: row.thumbKey,
        bytes: row.bytes,
        uploadedById: row.uploadedById,
      },
    });
  } catch (error) {
    console.error("photos: a transferred person's picture was not copied", String((error as Error)?.name));
  }
}
