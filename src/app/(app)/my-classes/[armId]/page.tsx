import { Fragment } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePageSession } from "@/lib/auth/page-session";
import { resolveBranchRole } from "@/lib/auth/branch-access";
import { checkArmAttendanceAccess } from "@/lib/attendance/access";
import { classLabel, isHiddenArm } from "@/lib/academics/class-label";
import { classSubjectChoices } from "@/lib/academics/class-subjects";
import { gradingInUse, marksOf, statusRows, termNow, todayText } from "@/lib/academics/staff-overview";
import { optionalCounts } from "@/lib/academics/optional-subjects";
import { offeredTo, offeringRule } from "@/lib/academics/arm-subjects";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { photosAvailable, withPhotos } from "@/lib/photos/service";
import { classTeacherSelect, classTeachersOf, teachingArms } from "@/lib/academics/teaching";
import { CURRENT_PLACE } from "@/lib/students/visibility";
import { LIVE_STAFF } from "@/lib/drafts/live";
import { SubjectTeachers } from "@/components/teaching/SubjectTeachers";
import { PageHeader } from "@/components/shell/PageHeader";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { Avatar } from "@/components/ui/Avatar";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { AddClassSubjects } from "@/components/teaching/AddClassSubjects";
import { AddPupil } from "@/components/students/AddPupil";
import { GuardianSuggestions } from "@/components/guardians/GuardianSuggestions";
import { OptionalChooserButton } from "@/components/teaching/OptionalChooserButton";
import { GradingCards } from "@/components/teaching/GradingCards";
import { MarksBar, marksStages } from "@/components/teaching/TeachingSections";
import { Lead, Second } from "@/components/names/Names";

export const metadata: Metadata = { title: "My class" };
export const dynamic = "force-dynamic";

// One class arm for the people who work with it (task 0139): its class teacher, its subject teachers and the branch's administrators; anyone else gets "not found". It shows and links;
// every API behind a link or button decides again.

const TILE = "rounded-2xl border border-line bg-surface p-5 shadow-card";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const SECONDARY = `inline-flex min-h-11 items-center justify-center rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-2 ${FOCUS}`;
const PRIMARY = `inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-strong px-4 text-sm font-semibold text-white hover:bg-brand-strong-hover ${FOCUS}`;

const query = (params: Record<string, string>) => new URLSearchParams(params).toString();

export default async function MyClassPage({ params }: { params: Promise<{ armId: string }> }) {
  const { session } = await requirePageSession();
  const { armId } = await params;
  const arm = await prisma.classArm.findFirst({
    where: { id: armId, archivedAt: null, classGroup: { archivedAt: null } },
    select: {
      id: true,
      name: true,
      isDefault: true,
      arabicText: true,
      branchId: true,
      classGroupId: true,
      categoryId: true,
      category: { select: { name: true, colour: true } },
      branch: { select: { name: true } },
      classGroup: { select: { name: true, arabicText: true, arms: { where: { archivedAt: null }, select: { id: true } } } },
      ...classTeacherSelect,
    },
  });
  if (!arm) notFound();
  const role = await resolveBranchRole(session.userId, arm.branchId);
  if (!role) notFound();
  const mine = (await teachingArms(session.userId, [arm.branchId])).find((a) => a.armId === arm.id);
  const isAdmin = role === Role.ADMIN;
  if (!isAdmin && !mine) notFound();

  const [classOfferings, assignments, permissions, term, enrolments, attendance] = await Promise.all([
    prisma.subjectOffering.findMany({
      where: { branchId: arm.branchId, classGroupId: arm.classGroupId, subject: { archivedAt: null } },
      orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        ...offeringRule,
        subject: { select: { id: true, name: true, arabicText: true, catalog: { select: { arabicText: true } } } },
      },
    }),
    prisma.staffSubjectAssignment.findMany({
      where: { branchId: arm.branchId, classArmId: arm.id, staffRecord: { archivedAt: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, subjectId: true, staffRecordId: true, staffRecord: { select: { title: true, firstName: true, lastName: true } } },
    }),
    staffPermissionsOf(arm.branchId),
    termNow(arm.branchId),
    prisma.studentEnrollment.findMany({
      where: { branchId: arm.branchId, classArmId: arm.id, ...CURRENT_PLACE, student: { archivedAt: null } },
      orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }, { student: { id: "asc" } }],
      select: {
        student: {
          select: {
            id: true,
            firstName: true,
            middleName: true,
            lastName: true,
            arabicText: true,
            admissionNo: true,
            gender: true,
            isDraft: true,
          },
        },
      },
    }),
    checkArmAttendanceAccess(arm.branchId, session.userId, arm.id),
  ]);
  // Task 0162: what this arm studies, optional as it is for this arm.
  const offerings = classOfferings.flatMap((o) => {
    const how = offeredTo(o, arm.categoryId);
    return how ? [{ ...o, isOptional: how.optional }] : [];
  });
  const pupils = await withPhotos(
    "student",
    enrolments.map((e) => e.student),
    (p) => p.id,
  );
  const counted = pupils.filter((p) => !p.isDraft).length;
  const rows = term.term ? await statusRows([term.term.id], [arm.id]) : [];
  // Optional subjects (task 0148): how many of this arm take each.
  const takers = await optionalCounts([arm.id]);
  const optional = offerings.filter((o) => o.isOptional).map((o) => o.subject);

  const teaches = new Set(mine?.subjects.map((s) => s.id) ?? []);
  const isClassTeacher = mine?.isClassTeacher ?? false;
  const mayWrite = role === Role.ADMIN || role === Role.TEACHING_STAFF;
  // The same rule as `mayEnterResults`; the results API decides again.
  const mayEnter = (subjectId: string) =>
    isAdmin || (mayWrite && (teaches.has(subjectId) || (isClassTeacher && permissions.classTeacherEnterMarks)));
  const mayAdd = isAdmin || (mayWrite && isClassTeacher && permissions.classTeacherAddSubjects);
  // Administrators register pupils on the Students page, with their guardians; this is the class teacher's (task 0149).
  const mayAddPupils = !isAdmin && mayWrite && isClassTeacher && permissions.classTeacherAddPupils;
  // A class teacher suggests guardians for their pupils; an administrator approves (task 0194). Administrators add guardians themselves.
  const maySuggestGuardians = !isAdmin && mayWrite && isClassTeacher && permissions.classTeacherSuggestGuardians;
  const offered = offerings.map((o) => o.subject);
  const mayTakeFromCatalogue = isAdmin || permissions.classTeacherAddFromCatalogue;
  const choices = mayAdd ? await classSubjectChoices(arm.branchId, arm.classGroupId, mayTakeFromCatalogue) : null;

  const label = classLabel(arm.classGroup.name, arm);
  const arabic = [arm.classGroup.arabicText, isHiddenArm(arm) ? null : arm.arabicText].filter(Boolean).join(" ");
  const teachers = classTeachersOf(arm);
  const person = (p: { title: string | null; firstName: string; lastName: string }) =>
    [p.title, p.firstName, p.lastName].filter(Boolean).join(" ");
  const myPart = [
    isClassTeacher && (teachers.length > 1 ? "You are a class teacher" : "You are the class teacher"),
    teaches.size > 0 && `You teach ${mine!.subjects.map((s) => s.name).join(", ")}`,
  ]
    .filter(Boolean)
    .join(" · ");
  // Administrators assign subject teachers here too.
  const staff = isAdmin
    ? await prisma.staffRecord.findMany({
        where: { branchId: arm.branchId, ...LIVE_STAFF },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
        select: { id: true, title: true, firstName: true, lastName: true, userId: true },
      })
    : [];
  // The class's own marking and any subject scheme that marks this arm; the branch's default is left to the overview.
  const grading = (
    await gradingInUse(
      { branchId: arm.branchId, branchName: arm.branch.name },
      [{ branchId: arm.branchId, classGroupId: arm.classGroupId, label }],
      [arm.id],
    )
  ).filter((g) => !g.isDefault || g.classes.length > 0);
  const where = { branch: arm.branchId, arm: arm.id };

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          href="/dashboard"
          prefetch={false}
          className={`inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-brand-fg hover:underline ${FOCUS}`}
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
          Overview
        </Link>
        <PageHeader
          title={<Lead english={label} arabic={arabic} branchId={arm.branchId} />}
          description={
            <>
              {arm.branch.name} ·{" "}
              {teachers.length === 0 ? (
                "No class teacher yet"
              ) : isAdmin ? (
                <>
                  {teachers.length === 1 ? "Class teacher: " : "Class teachers: "}
                  {teachers.map((teacher, i) => (
                    <Fragment key={teacher.id}>
                      {i > 0 && ", "}
                      <Link
                        href={`/staff/${teacher.id}`}
                        prefetch={false}
                        className={`rounded underline underline-offset-2 hover:text-fg ${FOCUS}`}
                      >
                        {person(teacher)}
                      </Link>
                    </Fragment>
                  ))}
                </>
              ) : (
                `${teachers.length === 1 ? "Class teacher" : "Class teachers"}: ${teachers.map(person).join(", ")}`
              )}
              {myPart && <span className="block">{myPart}</span>}
            </>
          }
        />
        {arabic && (
          <p className="text-lg text-fg">
            <Second english={label} arabic={arabic} branchId={arm.branchId} />
          </p>
        )}
        <nav aria-label={`Work for ${label}`} className="flex flex-wrap gap-2">
          {attendance.allowed && (
            <Link href={`/attendance?${query(where)}`} prefetch={false} className={SECONDARY}>
              Attendance
            </Link>
          )}
          <Link href={`/results?${query({ tab: "cards", ...where })}`} prefetch={false} className={SECONDARY}>
            Report cards
          </Link>
          {(isAdmin || (isClassTeacher && permissions.classTeacherViewBroadsheet)) && (
            <Link href={`/results/broadsheet?${query({ branch: arm.branchId, arm: arm.id })}`} prefetch={false} className={SECONDARY}>
              Broadsheet
            </Link>
          )}
          <Link href={`/timetable?${query({ branch: arm.branchId })}`} prefetch={false} className={SECONDARY}>
            Timetable
          </Link>
          <Link href={`/lms?${query({ branch: arm.branchId })}`} prefetch={false} className={SECONDARY}>
            Coursework
          </Link>
        </nav>
      </div>

      {/* Each section folds away, and stays as it was left on the next visit. */}
      <CollapsibleSection
        id="class-subjects"
        title="Subjects"
        bodyClassName="mt-3 space-y-3"
        actions={
          choices && (
            <AddClassSubjects
              armId={arm.id}
              className={arm.classGroup.name}
              severalArms={arm.classGroup.arms.length > 1}
              branch={choices.branch}
              catalogue={choices.catalogue}
            />
          )
        }
      >
        {!term.term && <p className="text-sm text-fg-muted">No current term is set, so marks are not counted.</p>}
        {offered.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
            This class studies no subjects yet, so there are no marks to enter.{" "}
            {mayAdd ? "Add its subjects to begin." : "An administrator or the class teacher adds them."}
          </p>
        ) : (
          <ul className={`divide-y divide-line ${TILE} py-2`}>
            {offered.map((s) => {
              const teachers = assignments.filter((a) => a.subjectId === s.id).map((a) => person(a.staffRecord));
              const seesMarks = isAdmin || isClassTeacher || teaches.has(s.id);
              const taking = takers.get(`${arm.id}|${s.id}`);
              const marks = term.term && seesMarks && taking !== 0 ? marksOf(rows, arm.id, s.id, taking ?? counted) : null;
              const arabicName = s.arabicText ?? s.catalog?.arabicText;
              return (
                <li key={s.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 sm:flex-1">
                    <p className="font-semibold wrap-break-word text-fg">
                      <Lead english={s.name} arabic={arabicName} branchId={arm.branchId} />{" "}
                      {arabicName && <Second english={s.name} arabic={arabicName} branchId={arm.branchId} />}
                    </p>
                    {taking !== undefined && (
                      <p className="text-xs font-semibold text-fg-muted">
                        Optional · {taking === 0 ? "No pupils chosen" : `${taking} of ${counted} pupils`}
                      </p>
                    )}
                    {isAdmin ? (
                      <SubjectTeachers
                        armId={arm.id}
                        classLabel={label}
                        subject={{ id: s.id, name: s.name }}
                        assigned={assignments
                          .filter((a) => a.subjectId === s.id)
                          .map((a) => ({ assignmentId: a.id, staffId: a.staffRecordId, name: person(a.staffRecord) }))}
                        staff={staff.map((p) => ({ id: p.id, name: person(p), signsIn: p.userId !== null }))}
                      />
                    ) : (
                      <p className="text-sm text-fg-muted">
                        {teachers.length > 0 ? `Taught by ${teachers.join(", ")}` : "No subject teacher yet"}
                      </p>
                    )}
                  </div>
                  {marks && (
                    <div className="sm:w-56">
                      <MarksBar marks={marks} />
                      {marksStages(marks) && <p className="text-xs text-fg-muted">{marksStages(marks)}</p>}
                    </div>
                  )}
                  {mayEnter(s.id) && (
                    <Link
                      href={`/results?${query({ ...where, subject: s.id })}`}
                      prefetch={false}
                      aria-label={`Enter marks for ${s.name}`}
                      className={PRIMARY}
                    >
                      Enter marks
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CollapsibleSection>

      {/* The choices are read through an API for administrators and teaching staff. */}
      {optional.length > 0 && (isAdmin || (mayWrite && isClassTeacher)) && (
        <CollapsibleSection
          id="class-optional"
          title="Optional subjects"
          bodyClassName="mt-3 space-y-3"
          actions={
            <OptionalChooserButton
              armId={arm.id}
              armLabel={label}
              label={isAdmin || (mayWrite && permissions.classTeacherChooseSubjects) ? "Choose pupils" : "See who takes them"}
              className={SECONDARY}
            />
          }
        >
          <ul className={`divide-y divide-line ${TILE} py-2`}>
            {optional.map((s) => {
              const taking = takers.get(`${arm.id}|${s.id}`) ?? 0;
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <p className="font-semibold wrap-break-word text-fg">{s.name}</p>
                  <p className="text-sm text-fg-muted">
                    {taking} of {counted} pupils
                  </p>
                </li>
              );
            })}
          </ul>
        </CollapsibleSection>
      )}

      <CollapsibleSection
        id="class-pupils"
        title={`Pupils (${pupils.length})`}
        bodyClassName="mt-3 space-y-3"
        actions={
          mayAddPupils && (
            <AddPupil
              classes={[{ armId: arm.id, label, photos: photosAvailable() && permissions.classTeacherEditPupils }]}
              today={todayText()}
              className={PRIMARY}
            />
          )
        }
      >
        {isClassTeacher && permissions.classTeacherEditPupils && pupils.length > 0 && (
          <p className="text-sm text-fg-muted">To correct a pupil&apos;s name or details, open the pupil.</p>
        )}
        {pupils.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">
            No pupil is placed in this class in the active session.
          </p>
        ) : (
          <ul className={`divide-y divide-line ${TILE} py-2`}>
            {pupils.map((p) => {
              const name = [p.firstName, p.middleName, p.lastName].filter(Boolean).join(" ");
              return (
                <li key={p.id} className="relative flex items-center gap-3 py-3">
                  <Avatar initials={`${p.firstName[0] ?? ""}${p.lastName[0] ?? ""}`.toUpperCase()} src={p.photoUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold wrap-break-word text-fg">
                      <Link
                        href={`/students/${p.id}`}
                        prefetch={false}
                        className={`rounded after:absolute after:inset-0 after:content-[''] hover:underline ${FOCUS}`}
                      >
                        <Lead english={name} arabic={p.arabicText} branchId={arm.branchId} />
                      </Link>{" "}
                      {p.arabicText && <Second english={name} arabic={p.arabicText} branchId={arm.branchId} />}
                    </p>
                    <p className="text-sm text-fg-muted">
                      {p.admissionNo}
                      {p.gender ? ` · ${p.gender === "MALE" ? "Male" : "Female"}` : ""}
                      {p.isDraft ? " · Draft" : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CollapsibleSection>

      {!isAdmin && isClassTeacher && (
        <GuardianSuggestions
          branchId={arm.branchId}
          roster={pupils
            .filter((p) => !p.isDraft)
            .map((p) => ({
              id: p.id,
              name: [p.firstName, p.middleName, p.lastName].filter(Boolean).join(" "),
              admissionNo: p.admissionNo,
            }))}
          may={maySuggestGuardians}
        />
      )}

      <CollapsibleSection id="class-grading" title="Assessment and grading" bodyClassName="mt-3">
        <GradingCards items={grading} showBranch={false} />
      </CollapsibleSection>
    </div>
  );
}
