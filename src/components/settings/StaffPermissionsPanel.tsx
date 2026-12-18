"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { SwitchField } from "@/components/ui/SwitchField";
import { getJson, sendJson } from "@/components/auth/postJson";

// What a branch lets its staff and class teachers do (task 0139): shown on Settings (a superadmin, every branch) and on Academics > Staff (that branch). Each switch is saved as it is
// flipped; the API decides who may and audits the change. With more than one school, each school's switches fold away under its name.

type Permissions = {
  viewAllPupils: boolean;
  classTeacherEditPupils: boolean;
  classTeacherAddPupils: boolean;
  classTeacherChooseSubjects: boolean;
  classTeacherEnterMarks: boolean;
  classTeacherWriteRemarks: boolean;
  classTeacherViewBroadsheet: boolean;
  classTeacherBulkDownloadCards: boolean;
  classTeacherAddSubjects: boolean;
  classTeacherAddFromCatalogue: boolean;
  classTeacherSuggestGuardians: boolean;
  emailAdminsOfPupilChanges: boolean;
};

const SWITCHES: { name: keyof Permissions; label: string; hint: string; under?: keyof Permissions }[] = [
  {
    name: "viewAllPupils",
    label: "Staff see every pupil of the branch",
    hint: "Off: staff who are not administrators see only the pupils of classes they are class teacher of or teach a subject in.",
  },
  {
    name: "classTeacherEditPupils",
    label: "Class teachers correct their pupils' names and details",
    hint: "Names, Arabic name, gender, date of birth, day or boarding. Admission number, class, guardians and standing stay with administrators.",
  },
  {
    name: "classTeacherAddPupils",
    label: "Class teachers add new pupils to their class",
    hint: "To their own class only. The admission number is given automatically; guardians are added by an administrator.",
  },
  {
    name: "classTeacherChooseSubjects",
    label: "Class teachers choose who takes optional subjects",
    hint: "For the pupils of their own class. Which subjects are optional is set by administrators.",
  },
  {
    name: "classTeacherEnterMarks",
    label: "Class teachers enter marks for all their class's subjects",
    hint: "Off: marks are entered by the teacher assigned to each subject (and by administrators).",
  },
  {
    name: "classTeacherWriteRemarks",
    label: "Class teachers write their remark on report cards",
    hint: "For the pupils of their own class, before results are published. Principal's remark stays with administrators.",
  },
  {
    name: "classTeacherViewBroadsheet",
    label: "Class teachers view and download their class broadsheet",
    hint: "Combined results table for their own class's pupils across subjects. Administrators can always view any class.",
  },
  {
    name: "classTeacherBulkDownloadCards",
    label: "Class teachers download report cards for their whole class in one PDF",
    hint: "All pupils of their own class or a filtered selection. Administrators can always download any class.",
  },
  {
    name: "classTeacherAddSubjects",
    label: "Class teachers add subjects to their class",
    hint: "They can add, never remove. Subjects belong to the class, so every arm of it gets them.",
  },
  {
    name: "classTeacherAddFromCatalogue",
    label: "... including from the school's subject catalogue",
    hint: "Adding one from the catalogue also makes it a subject of this branch.",
    under: "classTeacherAddSubjects",
  },
  {
    name: "classTeacherSuggestGuardians",
    label: "Class teachers suggest guardians for their pupils",
    hint: "An administrator approves each suggestion before anyone is linked. Teachers find a guardian who is already here by name and see only the last 4 digits of the phone. Off by default.",
  },
  {
    name: "emailAdminsOfPupilChanges",
    label: "E-mail administrators when class teachers add or change pupils",
    hint: "At most one an hour for each teacher, naming no pupil. The notifications bell shows every change either way.",
  },
];

function BranchSwitches({ branch, showName }: { branch: { id: string; name: string }; showName: boolean }) {
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void getJson(`/api/v1/settings/staff-permissions?branchId=${encodeURIComponent(branch.id)}`).then((reply) => {
      if (!live) return;
      if (reply.ok) {
        setError(null);
        setPermissions(reply.data!.permissions as Permissions);
      } else setError(reply.message ?? "Couldn't load these settings.");
    });
    return () => {
      live = false;
    };
  }, [branch.id]);

  async function set(name: keyof Permissions, on: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const reply = await sendJson("/api/v1/settings/staff-permissions", "PUT", { branchId: branch.id, [name]: on });
    setBusy(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    setPermissions(reply.data!.permissions as Permissions);
  }

  const body = (
    <>
      {error && <Alert variant="error">{error}</Alert>}
      {!permissions ? (
        !error && (
          <p className="text-sm text-fg-muted" aria-busy="true">
            Loading…
          </p>
        )
      ) : (
        <ul className="space-y-2">
          {SWITCHES.map((s) => {
            const blocked = s.under !== undefined && !permissions[s.under];
            return (
              <li key={s.name} className={s.under ? "pl-6" : ""}>
                <SwitchField
                  label={
                    showName ? (
                      <span>
                        {s.label}
                        <span className="sr-only"> ({branch.name})</span>
                      </span>
                    ) : (
                      s.label
                    )
                  }
                  checked={permissions[s.name] && !blocked}
                  disabled={busy || blocked}
                  onChange={(e) => void set(s.name, e.target.checked)}
                />
                <p className="pl-14 text-xs text-fg-muted">{s.hint}</p>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  if (!showName) return <div className="space-y-2">{body}</div>;
  return (
    <CollapsibleSection
      id={`staff-permissions:${branch.id}`}
      title={branch.name}
      headingLevel={3}
      className="border-t border-line pt-3"
      bodyClassName="space-y-2 pt-1"
    >
      {body}
    </CollapsibleSection>
  );
}

export function StaffPermissionsPanel({ branches }: { branches: { id: string; name: string }[] }) {
  if (branches.length === 0) return null;
  return (
    <section aria-labelledby="staff-permissions-heading" className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div>
        <h2 id="staff-permissions-heading" className="text-base font-semibold text-fg">
          What staff and class teachers may do
        </h2>
        {branches.length === 1 && <p className="text-sm text-fg-muted">{branches[0].name}</p>}
      </div>
      {branches.map((b) => (
        <BranchSwitches key={b.id} branch={b} showName={branches.length > 1} />
      ))}
    </section>
  );
}
