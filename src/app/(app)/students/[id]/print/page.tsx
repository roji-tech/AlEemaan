import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { requirePageSession } from "@/lib/auth/page-session";
import { isPlausibleId } from "@/lib/api/ids";
import { classLabel } from "@/lib/academics/class-label";
import { todayText } from "@/lib/academics/staff-overview";
import { profileFor } from "@/lib/settings/branch-profile";
import { photoOf } from "@/lib/photos/service";
import { inWords, pupilFile } from "@/lib/students/file";
import { FOCUS, ageOn, formatDay } from "@/components/people/file-parts";
import { PrintButton } from "@/components/people/PrintButton";
import { initialsOf } from "@/components/shell/nav";
import { ArabicText } from "@/components/ui/ArabicText";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { SCHOOL } from "@/schools";

export const metadata: Metadata = { title: "Student profile" };
export const dynamic = "force-dynamic";

// A pupil's profile on one A4 sheet (task 0145), shown as it will print. Who may open it, and what is on it, are the file page's own (`pupilFile`). The sheet is paper in either theme:
// its colours are fixed, not the theme's. Printing leaves out everything around it (globals.css, `data-a4-sheet`).

const HEADING = "border-b border-neutral-400 pb-1 text-xs font-bold tracking-wider text-neutral-900 uppercase";
const CELL = "border border-neutral-300 px-2 py-1.5 text-left align-top";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5 break-inside-avoid">
      <h2 className={HEADING}>{title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Pairs({ pairs }: { pairs: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2 print:grid-cols-2">
      {pairs.map(([label, value]) => (
        <div key={label} className="flex gap-3 border-b border-neutral-200 py-1.5">
          <dt className="w-32 shrink-0 text-neutral-600">{label}</dt>
          <dd className="min-w-0 font-semibold wrap-break-word">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function PupilProfileSheet({ params }: { params: Promise<{ id: string }> }) {
  const { session } = await requirePageSession();
  const { id } = await params;
  const file = isPlausibleId(id) ? await pupilFile(session.userId, id) : null;
  if (!file) notFound();
  const { student, name, className, contacts, guardiansLinked, attendance } = file;
  const school = await profileFor(student.branchId);
  const photo = await photoOf("student", student.id);
  const { address, phone, email, motto } = school.values;
  const today = todayText();
  const summary = attendance.ok ? attendance.data.summary : null;
  const status = [
    student.standing === "ACTIVE" ? null : inWords(student.standing),
    student.archived ? "Archived" : null,
    student.isDraft ? "Draft" : null,
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={`/students/${student.id}`}
          prefetch={false}
          className={`inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-brand-fg hover:underline ${FOCUS}`}
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
          Back to {student.firstName}
        </Link>
        <PrintButton />
      </div>

      <article
        data-a4-sheet
        aria-label={`Profile of ${name}`}
        className="mx-auto w-full max-w-[210mm] rounded-lg bg-white p-5 text-sm leading-snug text-neutral-900 shadow-card sm:p-[12mm] print:max-w-none print:rounded-none print:p-0 print:text-[10.5pt] print:shadow-none"
      >
        <header className="flex items-center gap-4 border-b-2 border-neutral-900 pb-3">
          {SCHOOL.logo && (
            // eslint-disable-next-line @next/next/no-img-element -- a small static file that must be there when the print dialog opens
            <img src={SCHOOL.logo.src} alt="" width={SCHOOL.logo.width} height={SCHOOL.logo.height} className="h-16 w-auto shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold wrap-break-word uppercase sm:text-xl">{school.schoolName}</p>
            {motto && <p className="text-neutral-600 italic">{motto}</p>}
            <p className="text-xs wrap-break-word text-neutral-600">
              {[student.branch.name, address, phone, email].filter(Boolean).join(" · ")}
            </p>
          </div>
        </header>

        <div className="mt-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xs font-bold tracking-[0.2em] text-neutral-600 uppercase">Student profile</h1>
            <p className="mt-2 text-2xl font-bold wrap-break-word">{name}</p>
            {student.arabicText && (
              <p className="text-lg">
                <ArabicText value={student.arabicText} />
              </p>
            )}
            <p className="mt-1 text-neutral-600">
              {student.admissionNo} · {className ?? "No class yet"}
            </p>
          </div>
          {/* A passport photograph's place (35 by 45 mm); initials when there is none. */}
          <div
            aria-hidden="true"
            className="flex h-[45mm] w-[35mm] shrink-0 items-center justify-center overflow-hidden border border-neutral-400 text-2xl font-bold text-neutral-500"
          >
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- our own access-checked route; it must be loaded before the print dialog opens
              <img src={photo} alt="" className="h-full w-full object-cover" />
            ) : (
              initialsOf(`${student.firstName} ${student.lastName}`, null)
            )}
          </div>
        </div>

        <Section title="Personal details">
          <Pairs
            pairs={[
              ["Surname", student.lastName],
              ["First name", student.firstName],
              ["Middle name", student.middleName ?? "—"],
              ["Gender", student.gender === "MALE" ? "Male" : "Female"],
              [
                "Date of birth",
                student.dateOfBirth ? `${formatDay(student.dateOfBirth)} (age ${ageOn(student.dateOfBirth, today)})` : "Not recorded",
              ],
              ["Day or boarding", student.residence ? inWords(student.residence) : "Not set"],
              ["Admission number", student.admissionNo],
              ["Class", className ?? "No class yet"],
              ["Branch", student.branch.name],
              ...(status.length > 0 ? [["Status", status.join(", ")] as const] : []),
            ]}
          />
        </Section>

        <Section title={guardiansLinked ? "Parents and guardians" : "Guardian contact"}>
          {contacts.length === 0 ? (
            <p className="text-neutral-600">No guardian contact is recorded.</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-neutral-100">
                  <th scope="col" className={CELL}>
                    Name
                  </th>
                  <th scope="col" className={CELL}>
                    Relationship
                  </th>
                  <th scope="col" className={CELL}>
                    Phone and email
                  </th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.key}>
                    <td className={`${CELL} wrap-break-word`}>
                      {c.name ?? "Not recorded"}
                      {c.main ? " (main contact)" : ""}
                      {c.blocked ? " (blocked)" : ""}
                    </td>
                    <td className={CELL}>{c.role ?? "—"}</td>
                    <td className={`${CELL} break-all`}>{[c.phone, c.email].filter(Boolean).join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        {summary && summary.total > 0 && (
          <Section title="Attendance">
            <p>
              {summary.attendanceRate}% · Present {summary.present} · Late {summary.late} · Absent {summary.absent} · Excused{" "}
              {summary.excused} · {summary.total} days recorded
            </p>
          </Section>
        )}

        {file.subjects.length > 0 && (
          <Section title="Subjects">
            <p className="wrap-break-word">{file.subjects.map((s) => (s.optional ? `${s.name} (optional)` : s.name)).join(", ")}</p>
          </Section>
        )}

        <Section title="Class history">
          {student.enrollments.length === 0 ? (
            <p className="text-neutral-600">Not placed in a class yet.</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-neutral-100">
                  <th scope="col" className={CELL}>
                    Session
                  </th>
                  <th scope="col" className={CELL}>
                    Class
                  </th>
                  <th scope="col" className={CELL}>
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {student.enrollments.map((e) => (
                  <tr key={e.id}>
                    <td className={CELL}>{e.session.label}</td>
                    <td className={CELL}>{classLabel(e.className, e.arm)}</td>
                    <td className={CELL}>{e.status === "ACTIVE" ? "Current" : inWords(e.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <footer className="mt-10 break-inside-avoid">
          <div className="grid grid-cols-2 gap-10">
            {["Class teacher", "Head teacher / Principal"].map((who) => (
              <p key={who} className="border-t border-neutral-500 pt-1 text-neutral-600">
                {who}: signature and date
              </p>
            ))}
          </div>
          <p className="mt-4 text-xs text-neutral-600">
            Confidential. Printed on {formatDay(today)} by {session.user.name ?? session.user.email}.
          </p>
        </footer>
      </article>
    </div>
  );
}
