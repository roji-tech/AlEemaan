"use client";

import { useSearchQuery } from "@/components/ui/useSearchQuery";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Collection, Item, ItemInitials } from "@/components/ui/Collection";
import { ListToolbar } from "@/components/ui/ListToolbar";
import { Pager } from "@/components/ui/Pager";
import { SelectField } from "@/components/ui/SelectField";
import { TONE } from "@/components/ui/tone";
import { usePagedList } from "@/components/ui/usePagedList";
import { useCollectionView } from "@/components/ui/useCollectionView";
import { ViewToggle } from "@/components/ui/ViewToggle";
import { initialsOf } from "@/components/shell/nav";
import { AddGuardianDialog } from "./AddGuardianDialog";
import { BulkImportDialog } from "@/components/bulk/BulkImportDialog";
import { guardianEntity } from "@/lib/bulk/guardians";
import { GuardianDialog } from "./GuardianDialog";
import { codeText, codeTone, relationshipLabel, type GuardianCard } from "./model";

// Users > Guardians (task 0113 D10; the maintainer 2026-11-19: "add Guardian to /users, and I wanna see all the children under a guardian when I click on it"). The guardians in reach,
// searched by name, phone or e-mail; a card says how many children (and how many more in branches the viewer does not run), whether a code was made, and from how many children the
// guardian is blocked. Opening one shows their children, with Block and Unblock (GuardianDialog). Each card names the first few children, and "Add guardian" connects a person to several
// pupils at once (task 0185). Task 0195: guardians added from a file before they have a pupil say "No pupil yet", a notice at the top counts them, and a filter lists only them.

function Chip({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={`rounded-full border px-2 py-0.5 max-w-full text-[11px] font-semibold ${TONE[tone].chip}`}>{children}</span>;
}

/// The children on a guardian's card: the first few by name and class, then how many more.
function Kids({ guardian }: { guardian: GuardianCard }) {
  if (guardian.kids.length === 0) return null;
  const more = guardian.children - guardian.kids.length;
  return (
    <div className="space-y-1.5 border-t border-line pt-3">
      <ul aria-label={`Pupils of ${guardian.name}`} className="space-y-2">
        {guardian.kids.map((kid) => (
          <li key={kid.studentId} className="flex items-center gap-2">
            <Avatar initials={initialsOf(kid.name, kid.name)} src={kid.photoUrl} size="xs" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium wrap-break-word text-fg">{kid.name}</p>
              <p className="text-xs wrap-break-word text-fg-muted">
                {[kid.className ?? "No class", relationshipLabel(kid.relationship, kid.relationshipNote), kid.archived ? "Archived" : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {kid.blocked && <Chip tone="danger">Blocked</Chip>}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-xs font-semibold text-fg-muted">+{more} more</p>}
    </div>
  );
}

export function GuardiansPanel({
  branches,
  onNotice,
  unconnected,
  onUnconnected,
}: {
  /// The branches the caller administers, for "Add many" (task 0190): the file is for one branch at a time.
  branches: readonly { id: string; name: string }[];
  onNotice: (text: string) => void;
  /// How many guardians in reach have no pupil yet (task 0195): what the notice says. The page knows it first; every list answer renews it, and `onUnconnected` hands the new number up
  /// so the tab's label follows.
  unconnected: number;
  onUnconnected: (count: number) => void;
}) {
  const [searchText, setSearchText] = useSearchQuery();
  const [q, setQ] = useState(searchText.trim());
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // "Add many" (task 0190): whether the dialog is open, the branch the file is for, and a key that gives each opening a clean dialog.
  const [bulk, setBulk] = useState<{ open: boolean; key: number }>({ open: false, key: 0 });
  const [bulkBranch, setBulkBranch] = useState(branches[0]?.id ?? "");
  const layout = useCollectionView("users-guardians", { defaultView: "grid" });
  const list = usePagedList<GuardianCard>({ endpoint: "/api/v1/guardians", key: "guardians", filters: { q, status }, limit: layout.size });

  const counted = list.extra?.unconnected;
  useEffect(() => {
    if (typeof counted === "number") onUnconnected(counted);
  }, [counted, onUnconnected]);

  useEffect(() => {
    if (searchText.trim() === q) return;
    const timer = setTimeout(() => setQ(searchText.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchText, q]);

  const clear = () => {
    setSearchText("");
    setQ("");
    setStatus("");
  };
  const filtered = Boolean(q || status);

  return (
    <div className="space-y-4">
      <ListToolbar
        searchValue={searchText}
        onSearch={setSearchText}
        searchPlaceholder="Search by name, phone or email"
        searchLabel="Search guardians"
        activeCount={status ? 1 : 0}
        onClear={clear}
        trailing={<ViewToggle view={layout.view} onChange={layout.setView} />}
      >
        <SelectField
          label="Access"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[
            { value: "", label: "Everyone" },
            { value: "blocked", label: "Blocked from a child" },
            { value: "nocode", label: "No code for this term" },
            { value: "unconnected", label: "Not connected to a pupil" },
          ]}
        />
      </ListToolbar>
      {unconnected > 0 && (
        <Alert variant="warning" announce={false}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p>
              {unconnected === 1
                ? "1 guardian is not connected to any pupil yet."
                : `${unconnected} guardians are not connected to any pupil yet.`}{" "}
              Open one and add their pupils, or add a file with admission numbers.
            </p>
            {status !== "unconnected" && (
              <Button variant="secondary" onClick={() => setStatus("unconnected")}>
                Show them
              </Button>
            )}
          </div>
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted" aria-live="polite">
          {list.meta ? `${list.meta.total} ${list.meta.total === 1 ? "guardian" : "guardians"}${filtered ? " match" : ""}` : " "}
        </p>
        <div className="flex flex-wrap gap-2">
          {branches.length > 0 && (
            <Button variant="secondary" onClick={() => setBulk((b) => ({ open: true, key: b.key + 1 }))}>
              Add many
            </Button>
          )}
          <Button onClick={() => setAdding(true)}>Add guardian</Button>
        </div>
      </div>
      {list.error ? (
        <Alert variant="error">{list.error}</Alert>
      ) : (
        <Collection
          label="Guardians"
          view={layout.view}
          state={list.items === null ? "loading" : list.items.length === 0 ? (filtered ? "nomatch" : "empty") : "ready"}
          loadingText="Loading guardians…"
          emptyText="No guardians yet. Add one here with their children, or on a pupil's form."
          noMatchText="No guardian matches."
          onClear={clear}
        >
          {(list.items ?? []).map((g) => (
            <Item
              key={g.id}
              leading={<ItemInitials text={initialsOf(g.name, g.email ?? g.name)} src={g.photoUrl} />}
              title={
                <button
                  type="button"
                  onClick={() => setOpen(g.id)}
                  className="rounded text-left after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {g.name}
                </button>
              }
              name={g.name}
              subtitle={[g.phone, g.email].filter(Boolean).join(" · ") || "No phone or email"}
              badges={
                <div className="flex flex-wrap gap-1.5">
                  {g.unconnected ? (
                    <Chip tone="warn">No pupil yet{g.registeredBranch ? ` · ${g.registeredBranch}` : ""}</Chip>
                  ) : (
                    <Chip tone="neutral">
                      {g.children} {g.children === 1 ? "child" : "children"}
                      {g.otherBranches > 0 ? ` (+${g.otherBranches} elsewhere)` : ""}
                    </Chip>
                  )}
                  <Chip tone={codeTone(g.code)}>{codeText(g.code)}</Chip>
                  {g.blocked > 0 && <Chip tone="danger">Blocked from {g.blocked}</Chip>}
                </div>
              }
              below={g.kids.length > 0 ? <Kids guardian={g} /> : undefined}
              actions={[{ id: "open", label: "Open", ariaLabel: `Open ${g.name}`, variant: "secondary", onClick: () => setOpen(g.id) }]}
            />
          ))}
        </Collection>
      )}
      {list.meta && (
        <Pager
          page={list.page}
          pages={list.meta.pages}
          onPage={list.setPage}
          label="Pages of guardians"
          total={list.meta.total}
          size={layout.size}
          sizes={layout.sizes}
          onSize={layout.setSize}
        />
      )}
      {branches.length > 0 && (
        <BulkImportDialog
          key={bulk.key}
          open={bulk.open}
          onClose={() => setBulk((b) => ({ ...b, open: false }))}
          entity={guardianEntity}
          title="Add guardians in bulk"
          description={`Into ${branches.find((b) => b.id === bulkBranch)?.name ?? "the branch"}. One row is one guardian and one child, found by admission number in this branch: write the same guardian again for each of their children. Leave the admission number empty to add the guardian now and connect their children later; those guardians are listed under "Not connected to a pupil". A guardian already here with that phone or e-mail and name is reused. For children of another branch, choose that branch and add a file for it. Nothing is saved until you press Save.`}
          endpoint="/api/v1/guardians/import"
          context={{ branchId: bulkBranch }}
          noun={{ one: "guardian row", many: "guardian rows" }}
          branchName={branches.find((b) => b.id === bulkBranch)?.name}
          branchChoices={branches}
          branchId={bulkBranch}
          onBranchChange={setBulkBranch}
          onSaved={(count) => {
            onNotice(`${count} ${count === 1 ? "guardian row" : "guardian rows"} added.`);
            list.reload();
          }}
        />
      )}
      <AddGuardianDialog
        open={adding}
        onClose={() => setAdding(false)}
        onDone={(text) => {
          setAdding(false);
          onNotice(text);
          list.reload();
        }}
      />
      <GuardianDialog
        guardianId={open}
        onClose={() => setOpen(null)}
        onChanged={(text) => {
          onNotice(text);
          list.reload();
        }}
      />
    </div>
  );
}
