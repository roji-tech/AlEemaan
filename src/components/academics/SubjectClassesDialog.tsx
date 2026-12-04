"use client";

import Link from "next/link";
import { Dialog } from "@/components/ui/Dialog";
import { armLabel, classLabel } from "@/lib/academics/class-label";

// The classes one subject is on (task 0154), opened by pressing the subject, live or archived. It holds nothing to type, so a press outside closes it.

export type SubjectClass = {
  id: string;
  name: string;
  /// An archived class still holds the subject (known for an archived subject only).
  archived?: boolean;
  arms: { id: string; name: string; isDefault?: boolean }[];
};
export type SubjectClasses = { name: string; archived: boolean; classes: SubjectClass[] };

const summary = ({ classes, archived }: SubjectClasses) => {
  if (classes.length === 0) return "No class studies it.";
  const count = `${classes.length} ${classes.length === 1 ? "class" : "classes"}`;
  return archived ? `${count}. The subject is archived: restore it to take it off a class.` : `${count}.`;
};

export function SubjectClassesDialog({
  target,
  canOpen,
  onClose,
}: {
  target: SubjectClasses | null;
  /// Whether to link each arm to its class page (administrators: a teacher may open only their own).
  canOpen: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      title={target ? `Classes studying ${target.name}` : "Classes"}
      description={target ? summary(target) : undefined}
    >
      {target && target.classes.length > 0 && (
        <ul aria-label="Classes" className="divide-y divide-line">
          {target.classes.map((c) => (
            <li key={c.id} className="py-3">
              <p className="text-sm font-semibold wrap-break-word text-fg">
                {c.name}
                {c.archived && <span className="font-normal text-fg-muted"> (archived class)</span>}
              </p>
              {canOpen && c.arms.length > 0 && (
                <ul className="mt-1 flex flex-wrap gap-2">
                  {c.arms.map((a) => (
                    <li key={a.id}>
                      <Link
                        href={`/my-classes/${a.id}`}
                        prefetch={false}
                        aria-label={`${armLabel(a) || "Class page"}, class page of ${classLabel(c.name, a)}`}
                        className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-medium text-brand-fg hover:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {armLabel(a) || "Class page"}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
