"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ChevronDownIcon } from "@/components/ui/icons";
import { getJson } from "@/components/auth/postJson";
import { classLabel } from "@/lib/academics/class-label";

// The way back from "Archive" on the Classes and Subjects tabs (task 0139): what is archived in this branch, folded under the list, each with Restore. Drawn only when something is.
export type ArchivedItem = {
  key: string;
  label: string;
  path: string;
  what: string;
  /// A subject's: the classes it is still on (it can be deleted only when there are none).
  classes?: { id: string; name: string; archived: boolean }[];
};

type Group = {
  id: string;
  name: string;
  archivedAt: string | null;
  arms: { id: string; name: string; isDefault?: boolean; archivedAt: string | null }[];
};
type Subject = { id: string; name: string; code: string | null; archivedAt: string | null; classes?: ArchivedItem["classes"] };

/// Archived classes, then archived arms of classes still in use (an archived class's arms come back with it); or archived subjects.
async function load(kind: "classes" | "subjects", branchId: string): Promise<ArchivedItem[] | null> {
  const q = `branchId=${encodeURIComponent(branchId)}&includeArchived=true`;
  if (kind === "subjects") {
    const reply = await getJson(`/api/v1/academics/subjects?${q}`);
    if (!reply.ok) return null;
    return (reply.data!.subjects as Subject[])
      .filter((s) => s.archivedAt)
      .map((s) => ({
        key: s.id,
        label: s.code ? `${s.name} (${s.code})` : s.name,
        path: `/api/v1/academics/subjects/${s.id}`,
        what: s.name,
        classes: s.classes ?? [],
      }));
  }
  const reply = await getJson(`/api/v1/academics/class-groups?${q}`);
  if (!reply.ok) return null;
  const groups = reply.data!.classGroups as Group[];
  return [
    ...groups
      .filter((g) => g.archivedAt)
      .map((g) => ({ key: g.id, label: g.name, path: `/api/v1/academics/class-groups/${g.id}`, what: g.name })),
    ...groups
      .filter((g) => !g.archivedAt)
      .flatMap((g) =>
        g.arms
          .filter((a) => a.archivedAt)
          .map((a) => ({
            key: a.id,
            label: `${classLabel(g.name, a)} (arm)`,
            path: `/api/v1/academics/arms/${a.id}`,
            what: classLabel(g.name, a),
          })),
      ),
  ];
}

export function ArchivedItems({
  kind,
  branchId,
  stamp,
  onRestore,
  onDelete,
  onShow,
}: {
  kind: "classes" | "subjects";
  branchId: string;
  /// Changes whenever the live list was reloaded, so what is archived is read again.
  stamp: unknown;
  onRestore: (item: ArchivedItem) => void;
  /// Offers Delete beside Restore for a subject on no class; the owner asks first, and the server refuses anything still in use.
  onDelete?: (item: ArchivedItem) => void;
  /// Pressing a subject's name shows its classes.
  onShow?: (item: ArchivedItem) => void;
}) {
  const [items, setItems] = useState<ArchivedItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    void load(kind, branchId).then((found) => {
      if (!live) return;
      setFailed(found === null);
      setItems(found ?? []);
    });
    return () => {
      live = false;
    };
  }, [kind, branchId, stamp]);

  if (failed) return <Alert variant="error">Couldn&apos;t load what is archived.</Alert>;
  if (items.length === 0) return null;
  const id = `archived-${kind}`;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl text-sm font-semibold text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ChevronDownIcon aria-hidden="true" className={`h-4 w-4 ${open ? "" : "-rotate-90"}`} />
        Archived ({items.length})
      </button>
      <ul
        id={id}
        hidden={!open}
        aria-label={`Archived ${kind}`}
        className="mt-2 divide-y divide-line rounded-2xl border border-line bg-surface px-4"
      >
        {open &&
          items.map((item) => (
            <li key={item.key} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 wrap-break-word">
                {onShow && item.classes ? (
                  <button
                    type="button"
                    onClick={() => onShow(item)}
                    aria-label={`Classes studying ${item.label}`}
                    aria-haspopup="dialog"
                    className="block min-h-6 rounded text-left text-sm font-semibold text-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {item.label}
                  </button>
                ) : (
                  <span className="block text-sm text-fg">{item.label}</span>
                )}
                {item.classes && (
                  <span className="block text-xs text-fg-muted">
                    {item.classes.length === 0
                      ? "On no class"
                      : `On ${item.classes.length} ${item.classes.length === 1 ? "class" : "classes"}: ${item.classes.map((c) => (c.archived ? `${c.name} (archived class)` : c.name)).join(", ")}. Restore it to take it off.`}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 gap-2">
                <Button variant="secondary" aria-label={`Restore ${item.what}`} onClick={() => onRestore(item)}>
                  Restore
                </Button>
                {onDelete && !item.classes?.length && (
                  <Button variant="ghost" aria-label={`Delete ${item.what}`} onClick={() => onDelete(item)}>
                    Delete
                  </Button>
                )}
              </span>
            </li>
          ))}
      </ul>
    </div>
  );
}
