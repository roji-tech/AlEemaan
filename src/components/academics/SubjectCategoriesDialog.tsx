"use client";

import { useState } from "react";
import { sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import type { Category } from "@/components/academics/class-category-types";

// Which categories of arm each subject of a class is for (task 0162). "Every arm" is the usual (and what a school with no categories has); "Chosen categories" shows, for each live category, whether the
// subject is Not offered, Required or Optional to arms of it. One save per subject, so a refusal ("marks not published yet would be left outside") names that subject and nothing else changes.

export type SubjectRule = { subjectId: string; isOptional: boolean; categories: { categoryId: string; isOptional: boolean }[] };
type Choice = "off" | "required" | "optional";

export function SubjectCategoriesDialog({
  classGroup,
  subjects,
  categories,
  onClose,
  onChanged,
}: {
  classGroup: { id: string; name: string; subjectRules: SubjectRule[] } | null;
  subjects: { id: string; name: string }[];
  categories: Category[];
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <Dialog
      open={classGroup !== null}
      onClose={onClose}
      title={classGroup ? `Subjects by category: ${classGroup.name}` : "Subjects by category"}
      wide
    >
      {classGroup && (
        <Body
          key={classGroup.id}
          classGroup={classGroup}
          subjects={subjects}
          categories={categories}
          onClose={onClose}
          onChanged={onChanged}
        />
      )}
    </Dialog>
  );
}

const choiceOf = (rule: SubjectRule, categoryId: string): Choice => {
  const link = rule.categories.find((c) => c.categoryId === categoryId);
  return !link ? "off" : link.isOptional ? "optional" : "required";
};

function Body({
  classGroup,
  subjects,
  categories,
  onClose,
  onChanged,
}: {
  classGroup: { id: string; name: string; subjectRules: SubjectRule[] };
  subjects: { id: string; name: string }[];
  categories: Category[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const live = categories.filter((c) => !c.archivedAt);
  const [rules, setRules] = useState<SubjectRule[]>(classGroup.subjectRules);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const nameOf = (id: string) => subjects.find((s) => s.id === id)?.name ?? "Subject";

  async function save(subjectId: string, next: { categoryId: string; isOptional: boolean }[]) {
    if (busy) return;
    setBusy(subjectId);
    setError(null);
    setDone(null);
    const reply = await sendJson(`/api/v1/academics/class-groups/${classGroup.id}/subject-categories`, "PUT", {
      subjectId,
      categories: next,
    });
    setBusy(null);
    if (!reply.ok) return setError(`${nameOf(subjectId)}: ${say(reply, "That didn't work.")}`);
    setRules((before) => before.map((r) => (r.subjectId === subjectId ? { ...r, categories: next } : r)));
    setDone(next.length === 0 ? `${nameOf(subjectId)} is for every arm.` : `${nameOf(subjectId)} is set by category.`);
    onChanged();
  }
  const setCategory = (rule: SubjectRule, categoryId: string, choice: Choice) => {
    const others = rule.categories.filter((c) => c.categoryId !== categoryId);
    if (choice === "off" && others.length === 0)
      return setError(
        `${nameOf(rule.subjectId)}: a subject set by category needs at least one category. Use "Make it for every arm" instead.`,
      );
    void save(rule.subjectId, choice === "off" ? others : [...others, { categoryId, isOptional: choice === "optional" }]);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        A subject is for every arm of {classGroup.name} unless you choose categories. For a chosen category it is Required or Optional; arms
        of other categories do not study it, and it is left off their report cards.
      </p>
      {error && <Alert variant="error">{error}</Alert>}
      <div aria-live="polite" className="empty:hidden">
        {done && <Alert variant="success">{done}</Alert>}
      </div>
      {live.length === 0 ? (
        <p className="text-sm text-fg-muted">Make a category first (Classes, Categories).</p>
      ) : rules.length === 0 ? (
        <p className="text-sm text-fg-muted">This class studies no subjects yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {rules.map((rule) => {
            const byCategory = rule.categories.length > 0;
            return (
              <li key={rule.subjectId} className="space-y-2 px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-fg">{nameOf(rule.subjectId)}</p>
                  <Button
                    variant="secondary"
                    disabled={busy !== null}
                    loading={busy === rule.subjectId}
                    aria-pressed={!byCategory}
                    onClick={() => void save(rule.subjectId, byCategory ? [] : [{ categoryId: live[0].id, isOptional: rule.isOptional }])}
                    aria-label={`${nameOf(rule.subjectId)}: ${byCategory ? "make it for every arm" : "choose categories"}`}
                  >
                    {byCategory ? "Make it for every arm" : "Choose categories"}
                  </Button>
                </div>
                {byCategory ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {live.map((c) => (
                      <SelectField
                        key={c.id}
                        label={`${c.name}`}
                        value={choiceOf(rule, c.id)}
                        disabled={busy !== null}
                        onChange={(e) => setCategory(rule, c.id, e.target.value as Choice)}
                        options={[
                          { value: "off", label: "Not offered" },
                          { value: "required", label: "Required" },
                          { value: "optional", label: "Optional" },
                        ]}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-fg-muted">Every arm · {rule.isOptional ? "Optional" : "Required"}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex justify-end pt-1">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
