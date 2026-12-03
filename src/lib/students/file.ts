import { Role } from "@prisma/client";
import { adminScope, branchIdsFor, resolveBranchRole } from "@/lib/auth/branch-access";
import { classLabel } from "@/lib/academics/class-label";
import { getStudentAttendanceHistory } from "@/lib/attendance/service";
import { studentGuardians } from "@/lib/guardians/service";
import { getStudent } from "@/lib/students/service";
import { pupilRestriction } from "@/lib/students/visibility";
import { relationshipLabel } from "@/components/guardians/model";

// What a pupil's file shows, for the screen (task 0141) and the A4 printout (task 0145) alike, so the two can never reveal different things. Who may open it is who may read the pupil
// (the same rule as `GET students/[id]`); `null` for anyone else. An administrator gets the pupil's guardians; other staff only the main contact the Students list already shows them.

export type PupilContact = {
  key: string;
  name: string | null;
  role: string | null;
  main: boolean;
  blocked: boolean;
  phone: string | null;
  email: string | null;
};

export async function pupilFile(userId: string, id: string) {
  const student = await getStudent(id, await branchIdsFor(userId), await pupilRestriction(userId));
  if (!student) return null;
  const role = await resolveBranchRole(userId, student.branchId);
  if (!role) return null;
  const isAdmin = role === Role.ADMIN;

  const current = student.enrollments.find((e) => e.status === "ACTIVE");
  const [attendance, linked] = await Promise.all([
    getStudentAttendanceHistory(student.id, userId),
    isAdmin
      ? studentGuardians(await adminScope(userId), student.id).then((list): PupilContact[] =>
          list.map((g) => ({
            key: g.guardianId,
            name: g.name,
            role: relationshipLabel(g.relationship),
            main: g.isMain,
            blocked: g.blocked !== null,
            phone: g.phone,
            email: g.email,
          })),
        )
      : Promise.resolve<PupilContact[]>([]),
  ]);
  // The contact saved on the record: what other staff are shown, and what an administrator is shown when no guardian is linked.
  const saved: PupilContact[] =
    student.guardianName || student.guardianPhone || student.guardianEmail
      ? [
          {
            key: "contact",
            name: student.guardianName,
            role: null,
            main: false,
            blocked: false,
            phone: student.guardianPhone,
            email: student.guardianEmail,
          },
        ]
      : [];

  return {
    student,
    role,
    isAdmin,
    name: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(" "),
    className: current ? classLabel(current.className, current.arm) : null,
    armId: current?.classArmId ?? null,
    contacts: linked.length > 0 ? linked : saved,
    guardiansLinked: linked.length > 0,
    attendance,
  };
}

/// "BOARDING" as "Boarding", "ON_LEAVE" as "On leave".
export const inWords = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");
