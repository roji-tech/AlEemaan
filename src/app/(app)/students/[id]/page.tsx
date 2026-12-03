import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Role } from "@prisma/client";
import { requirePageSession } from "@/lib/auth/page-session";
import { adminScope, branchIdsFor, resolveBranchRole } from "@/lib/auth/branch-access";
import { classLabel } from "@/lib/academics/class-label";
import { todayText } from "@/lib/academics/staff-overview";
import { teachingArms } from "@/lib/academics/teaching";
import { getStudentAttendanceHistory } from "@/lib/attendance/service";
import { studentGuardians } from "@/lib/guardians/service";
import { detailsEditor } from "@/lib/students/details";
import { getStudent } from "@/lib/students/service";
import { mayReadPupilResults, pupilRestriction } from "@/lib/students/visibility";
import { relationshipLabel } from "@/components/guardians/model";
import { PageHeader } from "@/components/shell/PageHeader";
import { EditPupilDetails } from "@/components/students/EditPupilDetails";
import { StandingBadge } from "@/components/standing/StandingBadge";
import { ArabicText } from "@/components/ui/ArabicText";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { ArrowLeftIcon } from "@/components/ui/icons";

export const metadata: Metadata = { title: "Student" };
export const dynamic = "force-dynamic";

// One pupil's file (task 0141): the page the Student Lookup tool, the Students list and a class page link to. Who may open it is who may read the pupil (the same rule as
// `GET students/[id]`): anyone else, and another branch, gets "not found". An administrator, and the pupil's class teacher while the branch allows it, correct the personal details here
// (task 0142; `?edit=1` opens the form); everything else is changed on the Students page. An administrator sees the pupil's guardians; other staff see the main contact the Students list
// already shows them.

const TILE = "rounded-2xl border border-line bg-surface p-5 shadow-card";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const SECONDARY = `inline-flex min-h-11 items-center justify-center rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-2 ${FOCUS}`;
const CHIP = "shrink-0 rounded-full border border-line-strong bg-surface-2 px-3 py-1 text-xs font-semibold text-fg-2";
const EMPTY = "rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted";

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const day = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
const words = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");
/// Whole years between two "YYYY-MM-DD" days.
const age = (born: string, today: string) =>
  Number(today.slice(0, 4)) - Number(born.slice(0, 4)) - (today.slice(5) < born.slice(5) ? 1 : 0);

type Contact = {
  key: string;
  name: string | null;
  role: string | null;
  main: boolean;
  blocked: boolean;
  phone: string | null;
  email: string | null;
};

export default async function StudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requirePageSession();
  const { id } = await params;
  const { edit } = await searchParams;
  const student = await getStudent(id, await branchIdsFor(session.userId), await pupilRestriction(session.userId));
  if (!student) notFound();
  const role = await resolveBranchRole(session.userId, student.branchId);
  if (!role) notFound();
  const isAdmin = role === Role.ADMIN;

  const current = student.enrollments.find((e) => e.status === "ACTIVE");
  const className = current ? classLabel(current.className, current.arm) : null;
  const armId = current?.classArmId ?? null;
  const [attendance, results, mine, linked] = await Promise.all([
    getStudentAttendanceHistory(student.id, session.userId),
    mayReadPupilResults(session.userId, student.branchId, role, student.id),
    armId && !isAdmin ? teachingArms(session.userId, [student.branchId]) : Promise.resolve([]),
    isAdmin
      ? studentGuardians(await adminScope(session.userId), student.id).then((list): Contact[] =>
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
      : Promise.resolve<Contact[]>([]),
  ]);
  // The contact saved on the record: what other staff are shown, and what an administrator is shown when no guardian is linked.
  const saved: Contact[] =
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
  const contacts = linked.length > 0 ? linked : saved;
  const opensClass = armId !== null && (isAdmin || mine.some((a) => a.armId === armId));
  const editor = await detailsEditor(session.userId, student);

  const name = [student.firstName, student.middleName, student.lastName].filter(Boolean).join(" ");
  const details: [string, string][] = [
    ["Admission number", student.admissionNo],
    ["Gender", student.gender === "MALE" ? "Male" : "Female"],
    ["Date of birth", student.dateOfBirth ? `${day(student.dateOfBirth)} (age ${age(student.dateOfBirth, todayText())})` : "Not recorded"],
    ["Class", className ?? "No class yet"],
    ["Branch", student.branch.name],
    ["Day or boarding", student.residence ? words(student.residence) : "Not set"],
  ];
  const summary = attendance.ok ? attendance.data.summary : null;

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          href={`/students?${new URLSearchParams({ branch: student.branchId })}`}
          prefetch={false}
          className={`inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-brand-fg hover:underline ${FOCUS}`}
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
          Students
        </Link>
        <PageHeader title={name} description={`${student.admissionNo} · ${student.branch.name} · ${className ?? "No class yet"}`} />
        {student.arabicText && (
          <p className="text-lg text-fg">
            <ArabicText value={student.arabicText} />
          </p>
        )}
        {(student.archived || student.isDraft || student.standing !== "ACTIVE") && (
          <p className="flex flex-wrap gap-2">
            <StandingBadge standing={student.standing} until={student.standingUntil} />
            {student.archived && <span className={CHIP}>Archived</span>}
            {student.isDraft && <span className={CHIP}>Draft</span>}
          </p>
        )}
        <nav aria-label={`Work for ${name}`} className="flex flex-wrap gap-2">
          {editor && (
            <EditPupilDetails
              // A new form after each save, filled with what was saved.
              key={student.updatedAt.toISOString()}
              studentId={student.id}
              name={name}
              today={todayText()}
              startOpen={edit === "1"}
              className={SECONDARY}
              saved={{
                firstName: student.firstName,
                middleName: student.middleName ?? "",
                lastName: student.lastName,
                arabicText: student.arabicText ?? "",
                gender: student.gender,
                dateOfBirth: student.dateOfBirth ?? "",
                residence: student.residence ?? "",
              }}
            />
          )}
          {results && armId && (
            <Link
              href={`/results?${new URLSearchParams({ tab: "cards", branch: student.branchId, arm: armId, student: student.id })}`}
              prefetch={false}
              className={SECONDARY}
            >
              Report card
            </Link>
          )}
          {opensClass && (
            <Link href={`/my-classes/${armId}`} prefetch={false} className={SECONDARY}>
              Class page
            </Link>
          )}
          {isAdmin && (
            <Link
              href={`/students?${new URLSearchParams({ branch: student.branchId, q: student.admissionNo })}`}
              prefetch={false}
              className={SECONDARY}
            >
              Manage in Students list
            </Link>
          )}
        </nav>
      </div>

      <CollapsibleSection id="student-details" title="Details" bodyClassName="mt-3">
        <dl className={`grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3 ${TILE}`}>
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-sm text-fg-muted">{label}</dt>
              <dd className="font-semibold wrap-break-word text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      </CollapsibleSection>

      <CollapsibleSection id="student-guardians" title={linked.length > 0 ? "Guardians" : "Guardian contact"} bodyClassName="mt-3">
        {contacts.length === 0 ? (
          <p className={EMPTY}>No guardian contact is recorded.</p>
        ) : (
          <ul className={`divide-y divide-line ${TILE} py-2`}>
            {contacts.map((c) => (
              <li key={c.key} className="py-3">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold wrap-break-word text-fg">{c.name ?? "Name not recorded"}</span>
                  {c.role && <span className="text-sm text-fg-muted">{c.role}</span>}
                  {c.main && <span className={CHIP}>Main contact</span>}
                  {c.blocked && <span className={CHIP}>Blocked</span>}
                </p>
                <p className="flex flex-wrap gap-x-5">
                  {c.phone && (
                    <a
                      href={`tel:${c.phone}`}
                      className={`inline-flex min-h-11 items-center rounded text-sm font-semibold break-all text-brand-fg hover:underline ${FOCUS}`}
                    >
                      {c.phone}
                    </a>
                  )}
                  {c.email && (
                    <a
                      href={`mailto:${c.email}`}
                      className={`inline-flex min-h-11 items-center rounded text-sm font-semibold break-all text-brand-fg hover:underline ${FOCUS}`}
                    >
                      {c.email}
                    </a>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleSection>

      {attendance.ok && summary && (
        <CollapsibleSection id="student-attendance" title="Attendance" bodyClassName="mt-3 space-y-3">
          {summary.total === 0 ? (
            <p className={EMPTY}>No attendance has been recorded yet.</p>
          ) : (
            <>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {(
                  [
                    ["Rate", `${summary.attendanceRate}%`],
                    ["Present", summary.present],
                    ["Late", summary.late],
                    ["Absent", summary.absent],
                    ["Excused", summary.excused],
                  ] as const
                ).map(([label, value]) => (
                  <li key={label} className="rounded-2xl border border-line bg-surface p-4 shadow-card">
                    <p className="text-sm text-fg-muted">{label}</p>
                    <p className="text-xl font-bold text-fg">{value}</p>
                  </li>
                ))}
              </ul>
              <ul className={`divide-y divide-line ${TILE} py-2`} aria-label="Latest attendance">
                {attendance.data.records.slice(0, 10).map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
                    <span className="text-fg">{day(r.date)}</span>
                    <span className="font-semibold text-fg">{words(r.status)}</span>
                    {r.remarks && <span className="w-full wrap-break-word text-fg-muted">{r.remarks}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </CollapsibleSection>
      )}

      <CollapsibleSection id="student-classes" title="Class history" bodyClassName="mt-3">
        {student.enrollments.length === 0 ? (
          <p className={EMPTY}>Not placed in a class yet.</p>
        ) : (
          <ul className={`divide-y divide-line ${TILE} py-2`}>
            {student.enrollments.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3">
                <span className="font-semibold wrap-break-word text-fg">{classLabel(e.className, e.arm)}</span>
                <span className="text-sm text-fg-muted">
                  {e.session.label} · {e.status === "ACTIVE" ? "Current" : words(e.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleSection>
    </div>
  );
}
