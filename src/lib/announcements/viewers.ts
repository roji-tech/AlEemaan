import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ViewerProfile } from "./rules";

// Who is reading or writing, branch by branch (task 0180): one person may be an administrator in one branch, a teacher in another and a parent in a third, so there is no single
// "their role". `all` is one profile per active membership; `in(branchId)` is the profile for that branch, with no rights when they hold nothing there.

export async function viewersOf(userId: string): Promise<{ all: ViewerProfile[]; in: (branchId: string | null) => ViewerProfile }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      isSuperAdmin: true,
      memberships: { where: { deactivatedAt: null }, orderBy: { createdAt: "asc" }, select: { role: true, branchId: true } },
    },
  });
  const isSuperAdmin = Boolean(user?.isSuperAdmin);
  const profile = (m?: { role: Role; branchId: string }): ViewerProfile => ({
    userId,
    role: isSuperAdmin ? Role.ADMIN : (m?.role ?? Role.STUDENT),
    isSuperAdmin,
    branchId: m?.branchId ?? null,
  });
  const memberships = user?.memberships ?? [];
  return {
    all: memberships.length > 0 ? memberships.map(profile) : [profile()],
    in: (branchId) => profile(memberships.find((m) => m.branchId === branchId)),
  };
}
