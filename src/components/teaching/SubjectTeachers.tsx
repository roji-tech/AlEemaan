"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { XIcon } from "@/components/ui/icons";
import { sendJson } from "@/components/auth/postJson";

// Who teaches one subject to one arm, changed from the class page (task 0139): an administrator assigns or removes a subject teacher where the subject is, over the same staff assignment
// API the Staff tab uses. Only drawn for administrators; the API decides again.
export function SubjectTeachers({
  armId,
  classLabel,
  subject,
  assigned,
  staff,
}: {
  armId: string;
  classLabel: string;
  subject: { id: string; name: string };
  assigned: { assignmentId: string; staffId: string; name: string }[];
  /// The branch's staff who may be assigned (live, not drafts); `signsIn` false = no account linked yet.
  staff: { id: string; name: string; signsIn: boolean }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const free = staff.filter((p) => !assigned.some((a) => a.staffId === p.id));
  const close = () => {
    setOpen(false);
    setPick("");
    setError(null);
  };

  async function run(call: () => ReturnType<typeof sendJson>, done: () => void) {
    if (pending) return;
    setPending(true);
    setError(null);
    const reply = await call();
    setPending(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    done();
    router.refresh();
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {assigned.length === 0 && <span className="text-sm text-fg-muted">No subject teacher yet</span>}
      {assigned.map((a) => (
        <span key={a.assignmentId} className="inline-flex items-center gap-1 rounded-full bg-surface-2 pl-3 text-sm text-fg">
          {a.name}
          <button
            type="button"
            disabled={pending}
            aria-label={`Remove ${a.name} from ${subject.name}`}
            onClick={() => void run(() => sendJson(`/api/v1/staff/${a.staffId}/assignments/${a.assignmentId}`, "DELETE"), close)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
          >
            <XIcon aria-hidden="true" className="h-4 w-4" />
          </button>
        </span>
      ))}
      <Button variant="ghost" onClick={() => setOpen(true)} aria-label={`Assign a teacher to ${subject.name}`}>
        Assign teacher
      </Button>
      {error && !open && (
        <div className="w-full">
          <Alert variant="error">{error}</Alert>
        </div>
      )}
      <Dialog open={open} onClose={close} title={`Who teaches ${subject.name}?`} description={classLabel}>
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}
          {free.length === 0 ? (
            <p className="text-sm text-fg-muted">
              There is nobody else to assign. Add or complete staff records on the Academics page, Staff tab.
            </p>
          ) : (
            <SelectField
              label="Teacher"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              disabled={pending}
              options={[
                { value: "", label: "Choose…" },
                ...free.map((p) => ({ value: p.id, label: p.signsIn ? p.name : `${p.name} (no sign-in yet)` })),
              ]}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={pending || !pick}
              onClick={() =>
                void run(() => sendJson(`/api/v1/staff/${pick}/assignments`, "POST", { subjectId: subject.id, classArmId: armId }), close)
              }
            >
              {pending ? "Assigning…" : "Assign"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
