import { prisma } from "@/lib/db";
import { adminScope, mayAdminister, resolveBranchRole } from "@/lib/auth/branch-access";
import { getStaff } from "@/lib/academics/staff";

// What a member of staff's file page shows, and who may see it (task 0143). It holds home addresses and next of kin, so it is narrower than the staff list: an administrator of the
// record's branch (a superadmin: any, including a record in no branch), or the person whose own record it is. `null` for everyone else, the same as an unknown id.

const iso = (day: Date | null) => (day ? day.toISOString().slice(0, 10) : null);

export async function staffFile(userId: string, id: string) {
  const row = await prisma.staffRecord.findUnique({
    where: { id },
    select: {
      branchId: true,
      userId: true,
      personId: true,
      dateOfBirth: true,
      address: true,
      employmentDate: true,
      nextOfKinName: true,
      nextOfKinRelationship: true,
      nextOfKinPhone: true,
      nextOfKinAddress: true,
    },
  });
  if (!row) return null;
  const scope = await adminScope(userId);
  const administers = row.branchId === null ? scope.superAdmin : mayAdminister(scope, row.branchId);
  const own = row.userId === userId && (row.branchId === null || (await resolveBranchRole(userId, row.branchId)) !== null);
  if (!administers && !own) return null;
  const found = await getStaff(id);
  if (!found) return null;

  // The same person's records in other branches (task 0114): a link only to those this reader may open.
  const others = row.personId
    ? await prisma.staffRecord.findMany({
        where: { personId: row.personId, id: { not: id }, archivedAt: null, branchId: { not: null } },
        select: { id: true, branchId: true, userId: true, branch: { select: { name: true } } },
        orderBy: { branch: { name: "asc" } },
      })
    : [];

  return {
    ...found,
    administers,
    own,
    private: {
      dateOfBirth: iso(row.dateOfBirth),
      address: row.address,
      employmentDate: iso(row.employmentDate),
      nextOfKin: {
        name: row.nextOfKinName,
        relationship: row.nextOfKinRelationship,
        phone: row.nextOfKinPhone,
        address: row.nextOfKinAddress,
      },
    },
    alsoIn: others.map((o) => ({
      id: o.id,
      branchName: o.branch?.name ?? "",
      opens: (o.branchId !== null && mayAdminister(scope, o.branchId)) || o.userId === userId,
    })),
  };
}
