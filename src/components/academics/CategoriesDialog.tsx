"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getJson, problemFor, sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { TONE } from "@/components/ui/tone";
import { CATEGORY_COLOURS, limitsText, toneOf, type Category } from "@/components/academics/class-category-types";

// A branch's categories of class arm (task 0162): "Science", "Art", "Commercial", anything. Administrators add, change and archive them here; the arm form picks one and a class subject can be
// set for chosen categories. Archiving is refused by the server while arms or class subjects still use it, and it says so.

export function CategoriesDialog({
  open,
  branchId,
  canEdit,
  onClose,
  onChanged,
}: {
  open: boolean;
  branchId: string;
  canEdit: boolean;
  onClose: () => void;
  /// Called after any change, so the Classes list reloads its categories.
  onChanged: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Class categories" wide>
      {open && <Body key={branchId} branchId={branchId} canEdit={canEdit} onClose={onClose} onChanged={onChanged} />}
    </Dialog>
  );
}

function Body({
  branchId,
  canEdit,
  onClose,
  onChanged,
}: {
  branchId: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [rows, setRows] = useState<Category[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | "new" | null>(null);

  const load = useCallback(async () => {
    const reply = await getJson(`/api/v1/academics/class-categories?branchId=${encodeURIComponent(branchId)}&includeArchived=true`);
    if (!reply.ok) return setError(say(reply, "Couldn't load the categories."));
    setError(null);
    setRows(reply.data!.categories as Category[]);
  }, [branchId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading when the window opens is exactly what this effect is for
    void load();
  }, [load]);

  async function archive(c: Category, archived: boolean) {
    setNotice(null);
    const reply = await sendJson(`/api/v1/academics/class-categories/${c.id}`, "PATCH", { archived });
    if (!reply.ok) return setError(say(reply, "That didn't work."));
    setError(null);
    setNotice(`${c.name} ${archived ? "archived" : "restored"}.`);
    await load();
    onChanged();
  }

  if (editing)
    return (
      <CategoryForm
        key={editing === "new" ? "new" : editing.id}
        branchId={branchId}
        category={editing === "new" ? null : editing}
        onCancel={() => setEditing(null)}
        onSaved={async (text) => {
          setEditing(null);
          setNotice(text);
          await load();
          onChanged();
        }}
      />
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        Name the kinds of class arm your school has, such as Science, Art or Commercial. An arm can be in one category, and a class subject
        can be for every arm or only for chosen categories. A school that makes none works as before.
      </p>
      {error && <Alert variant="error">{error}</Alert>}
      <div aria-live="polite" className="empty:hidden">
        {notice && <Alert variant="success">{notice}</Alert>}
      </div>
      {rows === null ? (
        !error && (
          <p className="text-sm text-fg-muted" aria-busy="true">
            Loading…
          </p>
        )
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong p-5 text-center text-sm text-fg-muted">No categories yet.</p>
      ) : (
        <ul aria-label="Categories" className="divide-y divide-line rounded-2xl border border-line">
          {rows.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              <span
                className={`inline-flex min-h-8 items-center rounded-full border px-3 text-sm font-semibold ${TONE[toneOf(c.colour)].chip}`}
              >
                {c.name}
              </span>
              <span className="min-w-0 flex-1 text-sm text-fg-muted">
                {c.archivedAt ? "Archived · " : ""}
                {c.arms} {c.arms === 1 ? "arm" : "arms"} · {c.subjects} {c.subjects === 1 ? "class subject" : "class subjects"}
                {limitsText(c.minSubjects, c.maxSubjects) ? ` · ${limitsText(c.minSubjects, c.maxSubjects)}` : ""}
              </span>
              {canEdit && (
                <span className="flex gap-2">
                  {!c.archivedAt && (
                    <Button variant="secondary" onClick={() => setEditing(c)} aria-label={`Edit category ${c.name}`}>
                      Edit
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => void archive(c, !c.archivedAt)}
                    aria-label={`${c.archivedAt ? "Restore" : "Archive"} category ${c.name}`}
                  >
                    {c.archivedAt ? "Restore" : "Archive"}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        {canEdit && <Button onClick={() => setEditing("new")}>New category</Button>}
      </div>
    </div>
  );
}

function CategoryForm({
  branchId,
  category,
  onCancel,
  onSaved,
}: {
  branchId: string;
  category: Category | null;
  onCancel: () => void;
  onSaved: (text: string) => Promise<void>;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [colour, setColour] = useState(category?.colour ?? "brand");
  const [min, setMin] = useState(category?.minSubjects?.toString() ?? "");
  const [max, setMax] = useState(category?.maxSubjects?.toString() ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!name.trim()) return setProblem("Give the category a name.");
    const count = (text: string) => (text.trim() === "" ? null : Number(text));
    const body = { name: name.trim(), colour, minSubjects: count(min), maxSubjects: count(max) };
    for (const v of [body.minSubjects, body.maxSubjects])
      if (v !== null && (!Number.isInteger(v) || v < 0 || v > 30))
        return setProblem("The fewest and most subjects are whole numbers from 0 to 30, or empty for no limit.");
    if (body.minSubjects !== null && body.maxSubjects !== null && body.minSubjects > body.maxSubjects)
      return setProblem("The fewest subjects cannot be more than the most.");
    setProblem(null);
    setPending(true);
    const reply = category
      ? await sendJson(`/api/v1/academics/class-categories/${category.id}`, "PATCH", body)
      : await sendJson("/api/v1/academics/class-categories", "POST", { branchId, ...body });
    setPending(false);
    if (!reply.ok) return setProblem(problemFor(reply, "name") ?? say(reply, "That didn't work."));
    await onSaved(`${body.name} ${category ? "saved" : "added"}.`);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <h3 className="text-base font-semibold text-fg">{category ? `Edit ${category.name}` : "New category"}</h3>
      <TextField
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={60}
        disabled={pending}
        autoComplete="off"
        error={problem}
      />
      <SelectField
        label="Colour"
        value={colour}
        onChange={(e) => setColour(e.target.value)}
        options={CATEGORY_COLOURS}
        disabled={pending}
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Fewest subjects"
          inputMode="numeric"
          value={min}
          onChange={(e) => setMin(e.target.value)}
          hint="Empty = no limit"
          disabled={pending}
        />
        <TextField
          label="Most subjects"
          inputMode="numeric"
          value={max}
          onChange={(e) => setMax(e.target.value)}
          hint="Only a warning, never a block"
          disabled={pending}
        />
      </div>
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending}>
          {pending ? "Working…" : category ? "Save" : "Add category"}
        </Button>
      </div>
    </form>
  );
}
