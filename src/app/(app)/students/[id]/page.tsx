import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Role } from "@prisma/client";
import { requirePageSession } from "@/lib/auth/page-session";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { classLabel } from "@/lib/academics/class-label";
import { todayText } from "@/lib/academics/staff-overview";
import { teachingArms } from "@/lib/academics/teaching";
import { detailsEditor } from "@/lib/students/details";
import { photoOf, photosAvailable } from "@/lib/photos/service";
import { inWords, pupilFile } from "@/lib/students/file";
import { mayReadPupilResults } from "@/lib/students/visibility";
import { CHIP, EMPTY, FOCUS, Facts, LINK, ProfileHeader, SECONDARY, TILE, ageOn, formatDay } from "@/components/people/file-parts";
import { initialsOf } from "@/components/shell/nav";
import { EditPupilDetails } from "@/components/students/EditPupilDetails";
import { PhotoEditor } from "@/components/photos/PhotoEditor";
import { StandingBadge } from "@/components/standing/StandingBadge";
import { Avatar } from "@/components/ui/Avatar";
import { OptionalChooserButton } from "@/components/teaching/OptionalChooserButton";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { ArrowLeftIcon, PrinterIcon } from "@/components/ui/icons";

export const metadata: Metadata = { title: "Student" };
export const dynamic = "force-dynamic";

// One pupil's file (task 0141): the page the Student Lookup tool, the Students list and a class page link to. Who may open it is who may read the pupil (the same rule as
// `GET students/[id]`): anyone else, and another branch, gets "not found". An administrator, and the pupil's class teacher while the branch allows it, correct the personal details here
// (task 0142); everything else is changed on the Students page. An administrator sees the pupil's guardians; other staff see the main contact the Students list
// already shows them.

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const { session } = await requirePageSession();
  const { id } = await params;
  const file = await pupilFile(session.userId, id);
  if (!file) notFound();
  const { student, role, isAdmin, name, className, armId, contacts, guardiansLinked, attendance, subjects, hasOptional } = file;
  const [results, mine] = await Promise.all([
    mayReadPupilResults(session.userId, student.branchId, role, student.id),
    armId && !isAdmin ? teachingArms(session.userId, [student.branchId]) : Promise.resolve([]),
  ]);
  const opensClass = armId !== null && (isAdmin || mine.some((a) => a.armId === armId));
  // Who chooses this pupil's optional subjects (task 0148): an administrator, or their class teacher while the branch lets; the API decides again.
  const mayChoose =
    hasOptional &&
    armId !== null &&
    !student.archived &&
    (isAdmin ||
      (role === Role.TEACHING_STAFF &&
        mine.some((a) => a.armId === armId && a.isClassTeacher) &&
        (await staffPermissionsOf(student.branchId)).classTeacherChooseSubjects));
  const editor = await detailsEditor(session.userId, student);
  const photo = await photoOf("student", student.id);
  const initials = initialsOf(`${student.firstName} ${student.lastName}`, null);

  const details: [string, string][] = [
    ["Admission number", student.admissionNo],
    ["Gender", student.gender === "MALE" ? "Male" : "Female"],
    [
      "Date of birth",
      student.dateOfBirth ? `${formatDay(student.dateOfBirth)} (age ${ageOn(student.dateOfBirth, todayText())})` : "Not recorded",
    ],
    ["Class", className ?? "No class yet"],
    ["Branch", student.branch.name],
    ["Day or boarding", student.residence ? inWords(student.residence) : "Not set"],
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
        <ProfileHeader
          branchId={student.branchId}
          photo={
            // Whoever may correct the details may also set the photograph (task 0144), where this deployment can store one.
            editor && photosAvailable() ? (
              <PhotoEditor name={name} initials={initials} photo={photo} endpoint={`/api/v1/students/${student.id}/photo`} />
            ) : (
              <Avatar initials={initials} src={photo} size="xl" />
            )
          }
          name={name}
          description={`${student.admissionNo} · ${student.branch.name} · ${className ?? "No class yet"}`}
          arabicText={student.arabicText}
          chips={
            (student.archived || student.isDraft || student.standing !== "ACTIVE") && (
              <>
                <StandingBadge standing={student.standing} until={student.standingUntil} />
                {student.archived && <span className={CHIP}>Archived</span>}
                {student.isDraft && <span className={CHIP}>Draft</span>}
              </>
            )
          }
          actions={
            <>
              {editor && (
                <EditPupilDetails
                  today={todayText()}
                  photos={photosAvailable()}
                  className={SECONDARY}
                  pupil={{
                    id: student.id,
                    name,
                    initials,
                    admissionNo: student.admissionNo,
                    className,
                    photo,
                    saved: {
                      firstName: student.firstName,
                      middleName: student.middleName ?? "",
                      lastName: student.lastName,
                      arabicText: student.arabicText ?? "",
                      gender: student.gender,
                      dateOfBirth: student.dateOfBirth ?? "",
                      residence: student.residence ?? "",
                    },
                  }}
                />
              )}
              <Link href={`/students/${student.id}/print`} prefetch={false} className={SECONDARY}>
                <PrinterIcon aria-hidden="true" className="h-4 w-4" />
                Print profile
              </Link>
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
            </>
          }
        />
      </div>

      <CollapsibleSection id="student-details" title="Details" bodyClassName="mt-3">
        <Facts facts={details} />
      </CollapsibleSection>

      <CollapsibleSection id="student-guardians" title={guardiansLinked ? "Guardians" : "Guardian contact"} bodyClassName="mt-3">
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
                    <a href={`tel:${c.phone}`} className={LINK}>
                      {c.phone}
                    </a>
                  )}
                  {c.email && (
                    <a href={`mailto:${c.email}`} className={LINK}>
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
                    <span className="text-fg">{formatDay(r.date)}</span>
                    <span className="font-semibold text-fg">{inWords(r.status)}</span>
                    {r.remarks && <span className="w-full wrap-break-word text-fg-muted">{r.remarks}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </CollapsibleSection>
      )}

      {(subjects.length > 0 || hasOptional) && (
        <CollapsibleSection
          id="student-subjects"
          title="Subjects"
          bodyClassName="mt-3"
          actions={
            mayChoose && (
              <OptionalChooserButton
                armId={armId!}
                armLabel={className ?? "Class"}
                pupilId={student.id}
                label="Choose optional subjects"
                className={SECONDARY}
              />
            )
          }
        >
          {subjects.length === 0 ? (
            <p className={EMPTY}>No subjects yet.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {subjects.map((s) => (
                <li key={s.id} className={CHIP}>
                  {s.name}
                  {s.optional && <span className="font-normal text-fg-muted"> · optional</span>}
                </li>
              ))}
            </ul>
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
                  {e.session.label} · {e.status === "ACTIVE" ? "Current" : inWords(e.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleSection>
    </div>
  );
}
