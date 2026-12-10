import { prisma } from "@/lib/db";
import {
  isAnnouncementVisible,
  sortAnnouncements,
  canAuthorAnnouncements,
  canManageAnnouncement,
  type ViewerProfile,
  AnnouncementStatus,
} from "./rules";
import type { CreateAnnouncementInput, UpdateAnnouncementInput } from "./validation";

export class AnnouncementPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnnouncementPermissionError";
  }
}

/// A class by its full name ("JSS 1 A"), which needs its group.
const ARM = { id: true, name: true, isDefault: true, classGroup: { select: { name: true } } } as const;

/// `viewers`: the person as they are in each branch that matters here (`viewers.ts`); something is theirs to see when any one of those may see it.
export async function listAnnouncements(viewers: ViewerProfile[], filter?: { branchId?: string; status?: AnnouncementStatus }) {
  const where: Record<string, unknown> = {};

  if (filter?.status) {
    where.status = filter.status;
  }

  // Branch filter: if specified, get that branch + school-wide announcements
  if (filter?.branchId) {
    where.OR = [{ branchId: filter.branchId }, { branchId: null }];
  } else if (!viewers.some((v) => v.isSuperAdmin)) {
    where.OR = [{ branchId: { in: viewers.flatMap((v) => (v.branchId ? [v.branchId] : [])) } }, { branchId: null }];
  }

  const items = await prisma.announcement.findMany({
    where,
    include: {
      branch: { select: { id: true, name: true } },
      classArm: { select: ARM },
      author: { select: { id: true, name: true, email: true } },
    },
    orderBy: { publishedAt: "desc" },
  });

  const visible = items.filter((ann) => viewers.some((v) => isAnnouncementVisible(ann, v)));
  return sortAnnouncements(visible);
}

export async function getAnnouncement(id: string, viewers: ViewerProfile[]) {
  const item = await prisma.announcement.findUnique({
    where: { id },
    include: {
      branch: { select: { id: true, name: true } },
      classArm: { select: ARM },
      author: { select: { id: true, name: true, email: true } },
    },
  });

  if (!item) {
    return null;
  }

  if (!viewers.some((v) => isAnnouncementVisible(item, v))) {
    return null;
  }

  return item;
}

const SCHOOL_WIDE = "Only super administrators can broadcast school-wide announcements";

/// A class named on an announcement is one of the announcement's own branch.
async function refuseForeignArm(classArmId: string | null | undefined, branchId: string | null | undefined) {
  if (!classArmId) return;
  const arm = branchId ? await prisma.classArm.findFirst({ where: { id: classArmId, branchId }, select: { id: true } }) : null;
  if (!arm) throw new AnnouncementPermissionError("That class is not in this branch.");
}

/// May this person change or remove it? A superadmin any; otherwise they must still publish in its branch (an administrator or teaching staff there), and be its administrator or its author.
/// A school-wide one is a superadmin's alone: nobody keeps hold of one by having written it.
function mayChange(existing: { branchId: string | null; authorUserId: string }, viewer: ViewerProfile): boolean {
  if (viewer.isSuperAdmin) return true;
  if (!existing.branchId || viewer.branchId !== existing.branchId || !canAuthorAnnouncements(viewer.role)) return false;
  return canManageAnnouncement(existing, viewer);
}

export async function createAnnouncement(authorUserId: string, viewer: ViewerProfile, input: CreateAnnouncementInput) {
  if (!canAuthorAnnouncements(viewer.role, viewer.isSuperAdmin)) {
    throw new AnnouncementPermissionError("You do not have permission to publish announcements");
  }

  // Non-superadmins cannot author school-wide announcements
  if (!input.branchId && !viewer.isSuperAdmin) {
    throw new AnnouncementPermissionError(SCHOOL_WIDE);
  }

  await refuseForeignArm(input.classArmId, input.branchId);

  return prisma.announcement.create({
    data: {
      branchId: input.branchId ?? null,
      classArmId: input.classArmId ?? null,
      title: input.title.trim(),
      body: input.body.trim(),
      targetRoles: input.targetRoles,
      status: input.status,
      isPinned: input.isPinned,
      authorUserId,
      publishedAt: input.publishedAt,
      expiresAt: input.expiresAt,
    },
    include: {
      branch: { select: { id: true, name: true } },
      classArm: { select: ARM },
      author: { select: { id: true, name: true, email: true } },
    },
  });
}

export async function updateAnnouncement(id: string, viewerIn: (branchId: string | null) => ViewerProfile, input: UpdateAnnouncementInput) {
  const existing = await prisma.announcement.findUnique({ where: { id } });
  if (!existing) {
    return null;
  }

  const viewer = viewerIn(existing.branchId);
  if (!mayChange(existing, viewer)) {
    throw new AnnouncementPermissionError("You do not have permission to update this announcement");
  }
  // Where it ends up is checked too: an edit must not do what a new announcement may not.
  const branchId = input.branchId === undefined ? existing.branchId : input.branchId;
  if (!branchId && !viewer.isSuperAdmin) throw new AnnouncementPermissionError(SCHOOL_WIDE);
  if (branchId && !canAuthorAnnouncements(viewerIn(branchId).role, viewer.isSuperAdmin)) {
    throw new AnnouncementPermissionError("You do not have permission to publish announcements in that branch");
  }
  if (input.classArmId !== undefined || branchId !== existing.branchId) {
    await refuseForeignArm(input.classArmId === undefined ? existing.classArmId : input.classArmId, branchId);
  }

  return prisma.announcement.update({
    where: { id },
    data: {
      branchId: input.branchId,
      classArmId: input.classArmId,
      title: input.title?.trim(),
      body: input.body?.trim(),
      targetRoles: input.targetRoles,
      status: input.status,
      isPinned: input.isPinned,
      publishedAt: input.publishedAt,
      expiresAt: input.expiresAt,
    },
    include: {
      branch: { select: { id: true, name: true } },
      classArm: { select: ARM },
      author: { select: { id: true, name: true, email: true } },
    },
  });
}

export async function deleteAnnouncement(id: string, viewerIn: (branchId: string | null) => ViewerProfile) {
  const existing = await prisma.announcement.findUnique({ where: { id } });
  if (!existing) {
    return null;
  }

  if (!mayChange(existing, viewerIn(existing.branchId))) {
    throw new AnnouncementPermissionError("You do not have permission to delete this announcement");
  }

  return prisma.announcement.delete({ where: { id } });
}
