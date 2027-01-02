import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageSession } from "@/lib/auth/page-session";
import { isPlausibleId } from "@/lib/api/ids";
import { classLabel } from "@/lib/academics/class-label";
import { todayText } from "@/lib/academics/staff-overview";
import { staffFile } from "@/lib/academics/staff-file";
import { photoOf, photosAvailable } from "@/lib/photos/service";
import { CATEGORY_TEXT, GENDER_TEXT, displayName, roleLine } from "@/components/academics/staff-model";
import { CHIP, EMPTY, FOCUS, Facts, LINK, ProfileHeader, SECONDARY, TILE, ageOn, formatDay } from "@/components/people/file-parts";
import { initialsOf } from "@/components/shell/nav";
import { PhotoEditor } from "@/components/photos/PhotoEditor";
import { StandingBadge } from "@/components/standing/StandingBadge";
import { Avatar } from "@/components/ui/Avatar";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { UNPLACED } from "@/components/ui/branch-selection";

export const metadata: Metadata = { title: "Staff member" };
export const dynamic = "force-dynamic";

// One member of staff's file, read only (task 0143), opened from the staff list, the top-bar search, a class page and the person's own Account page. Who may open it is `staffFile`'s
// rule: an administrator of the record's branch, or the person themself; anyone else gets "not found". Changes are made in the staff list.

export default async function StaffPage({ params }: { params: Promise<{ id: string }> }) {
  const { session } = await requirePageSession();
  const { id } = await params;
  const file = isPlausibleId(id) ? await staffFile(session.userId, id) : null;
  if (!file) notFound();
  const { staff, assignments, administers, own, alsoIn } = file;
  const hidden = file.private;

  const name = displayName(staff);
  const photo = await photoOf("staff", staff.id);
  const initials = initialsOf(`${staff.firstName} ${staff.lastName}`, staff.email);
  const branch = staff.branchName ?? "Not placed in a branch";
  const list = { tab: "staff", branch: staff.branchId ?? UNPLACED };
  const inList = `/academics?${new URLSearchParams({ ...list, q: `${staff.firstName} ${staff.lastName}` })}`;
  const tel = (phone: string) => `tel:${phone.replace(/[^0-9+]/g, "")}`;

  const details: [string, string][] = [
    ["Kind of staff", CATEGORY_TEXT[staff.category]],
    ...(staff.category === "NON_TEACHING" ? [["Job title", staff.designation ?? "Not given"] as [string, string]] : []),
    ["Role", staff.role ?? "Not given"],
    ["Qualification", staff.qualification ?? "Not given"],
    ["Title", staff.title ?? "Not given"],
    ["Gender", staff.gender ? GENDER_TEXT[staff.gender] : "Not given"],
    ["NYSC corps member", staff.corpsMember ? "Yes" : "No"],
    ...(hidden.dateOfBirth
      ? [["Date of birth", `${formatDay(hidden.dateOfBirth)} (age ${ageOn(hidden.dateOfBirth, todayText())})`] as [string, string]]
      : []),
    ...(hidden.employmentDate ? [["Employed since", formatDay(hidden.employmentDate)] as [string, string]] : []),
  ];
  const kin = hidden.nextOfKin;
  const hasKin = Boolean(kin.name || kin.phone || kin.address || kin.relationship);

  // The classes this person works with, one line each: class teacher, and the subjects taught there.
  const classes = new Map<string, { label: string; classTeacher: boolean; subjects: string[] }>();
  for (const c of staff.classTeacherOf) classes.set(c.armId, { label: c.label, classTeacher: true, subjects: [] });
  for (const a of assignments) {
    const entry = classes.get(a.classArmId) ?? { label: classLabel(a.classGroupName, a.armName), classTeacher: false, subjects: [] };
    entry.subjects.push(a.subjectName);
    classes.set(a.classArmId, entry);
  }

  const account =
    staff.account.state === "linked"
      ? `Can sign in${staff.account.email ? ` as ${staff.account.email}` : ""}${staff.account.deactivated ? " (deactivated)" : ""}`
      : staff.invited
        ? staff.invited.expired
          ? "Invitation ran out"
          : "Invited, waiting"
        : "No sign-in";

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          href={administers ? `/academics?${new URLSearchParams(list)}` : "/account"}
          prefetch={false}
          className={`inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-brand-fg hover:underline ${FOCUS}`}
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
          {administers ? "Staff" : "Account"}
        </Link>
        <ProfileHeader
          branchId={staff.branchId}
          photo={
            photosAvailable() ? (
              <PhotoEditor name={name} initials={initials} photo={photo} endpoint={`/api/v1/staff/${staff.id}/photo`} />
            ) : (
              <Avatar initials={initials} src={photo} size="xl" />
            )
          }
          name={name}
          description={`${roleLine(staff)} · ${branch}`}
          arabicText={staff.arabicText}
          chips={
            (staff.archived || staff.isDraft || staff.standing !== "ACTIVE" || staff.corpsMember) && (
              <>
                <StandingBadge standing={staff.standing} until={staff.standingUntil} />
                {staff.corpsMember && <span className={CHIP}>NYSC corps member</span>}
                {staff.archived && <span className={CHIP}>Archived</span>}
                {staff.isDraft && <span className={CHIP}>Draft</span>}
              </>
            )
          }
          actions={
            <>
              {!own && staff.phone && (
                <a href={tel(staff.phone)} className={SECONDARY}>
                  Call
                </a>
              )}
              {!own && staff.email && (
                <a href={`mailto:${staff.email}`} className={SECONDARY}>
                  Email
                </a>
              )}
              {administers && (
                <Link href={inList} prefetch={false} className={SECONDARY}>
                  Manage in staff list
                </Link>
              )}
              {own && (
                <Link href="/account" prefetch={false} className={SECONDARY}>
                  Account settings
                </Link>
              )}
            </>
          }
        />
        {staff.isDraft && staff.missing.length > 0 && (
          <p className="rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-fg-2">
            This record is a draft. Missing: {staff.missing.join(", ")}.
          </p>
        )}
      </div>

      <CollapsibleSection id="staff-details" title="Details" bodyClassName="mt-3">
        <Facts facts={details} />
      </CollapsibleSection>

      <CollapsibleSection id="staff-contact" title="Contact" bodyClassName="mt-3">
        <Facts
          facts={[
            [
              "Phone",
              staff.phone ? (
                <a href={tel(staff.phone)} className={LINK}>
                  {staff.phone}
                </a>
              ) : (
                "Not given"
              ),
            ],
            [
              "Email",
              staff.email ? (
                <a href={`mailto:${staff.email}`} className={LINK}>
                  {staff.email}
                </a>
              ) : (
                "Not given"
              ),
            ],
            ["Address", hidden.address ?? "Not given"],
          ]}
        />
      </CollapsibleSection>

      {hasKin && (
        <CollapsibleSection id="staff-kin" title="Next of kin" bodyClassName="mt-3">
          <Facts
            facts={[
              ["Name", kin.name ?? "Not given"],
              ["Relationship", kin.relationship ?? "Not given"],
              [
                "Phone",
                kin.phone ? (
                  <a href={tel(kin.phone)} className={LINK}>
                    {kin.phone}
                  </a>
                ) : (
                  "Not given"
                ),
              ],
              ["Address", kin.address ?? "Not given"],
            ]}
          />
        </CollapsibleSection>
      )}

      <CollapsibleSection id="staff-teaching" title="Classes and subjects" bodyClassName="mt-3">
        {classes.size === 0 ? (
          <p className={EMPTY}>Not the class teacher of any class and not assigned a subject.</p>
        ) : (
          <ul className={`divide-y divide-line ${TILE} py-2`}>
            {[...classes].map(([armId, c]) => (
              <li key={armId} className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div className="min-w-0">
                  <p className="font-semibold wrap-break-word text-fg">
                    {/* A class page opens for the branch's administrators and for those who teach the class. */}
                    {administers || own ? (
                      <Link
                        href={`/my-classes/${armId}`}
                        prefetch={false}
                        className={`rounded after:absolute after:inset-0 after:content-[''] hover:underline ${FOCUS}`}
                      >
                        {c.label}
                      </Link>
                    ) : (
                      c.label
                    )}
                  </p>
                  <p className="text-sm wrap-break-word text-fg-muted">
                    {c.subjects.length > 0 ? c.subjects.join(", ") : "No subject assigned"}
                  </p>
                </div>
                {c.classTeacher && <span className={CHIP}>Class teacher</span>}
              </li>
            ))}
          </ul>
        )}
      </CollapsibleSection>

      {staff.departments.length > 0 && (
        <CollapsibleSection id="staff-departments" title="Departments" bodyClassName="mt-3">
          <ul className={`divide-y divide-line ${TILE} py-2`}>
            {staff.departments.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-4 py-3">
                <span className="font-semibold wrap-break-word text-fg">{d.name}</span>
                {d.isHead && <span className={CHIP}>Head</span>}
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      )}

      <CollapsibleSection id="staff-account" title="Sign-in and branches" bodyClassName="mt-3">
        <Facts
          facts={[
            ["Sign-in", account],
            ["Branch", branch],
            ...(alsoIn.length > 0
              ? [
                  [
                    "Also in",
                    <span key="also" className="flex flex-wrap gap-x-4">
                      {alsoIn.map((o) =>
                        o.opens ? (
                          <Link key={o.id} href={`/staff/${o.id}`} prefetch={false} className={LINK}>
                            {o.branchName}
                          </Link>
                        ) : (
                          <span key={o.id}>{o.branchName}</span>
                        ),
                      )}
                    </span>,
                  ] as const,
                ]
              : []),
          ]}
        />
      </CollapsibleSection>
    </div>
  );
}
