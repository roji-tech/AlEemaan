"use client";

import { useState } from "react";
import { sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import type { Category } from "@/components/academics/class-category-types";
import type { SubjectRule } from "@/lib/academics/arm-subjects-rules";

// Which categories of arm each subject of a class is for (task 0162). "Every arm" is the usual (and what a school with no categories has); "Chosen categories" shows, for each live category, whether the
// subject is Not offered, Required or Optional to arms of it. One save per subject, so a refusal ("marks not published yet would be left outside") names that subject and nothing else changes.

type ClassRules = { id: string; name: string; subjectRules: SubjectRule[] };
type Choice = "off" | "required" | "optional";

export function SubjectCategoriesDialog({
  classGroup,
  others,
  subjects,
  categories,
  onClose,
  onChanged,
}: {
  classGroup: ClassRules | null;
  /// The branch's other classes, to copy from.
  others: ClassRules[];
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
          others={others}
          subjects={subjects}
          categories={categories}
          onClose={onClose}
          onChanged={onChanged}
        />
      )}
    </Dialog>
  );
}

const sameChoices = (a: SubjectRule["categories"], b: SubjectRule["categories"]) =>
  a.length === b.length && a.every((x) => b.some((y) => y.categoryId === x.categoryId && y.isOptional === x.isOptional));

const choiceOf = (rule: SubjectRule, categoryId: string): Choice => {
  const link = rule.categories.find((c) => c.categoryId === categoryId);
  return !link ? "off" : link.isOptional ? "optional" : "required";
};

function Body({
  classGroup,
  others,
  subjects,
  categories,
  onClose,
  onChanged,
}: {
  classGroup: ClassRules;
  others: ClassRules[];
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
  const [from, setFrom] = useState("");
  // "Choose categories" only shows the boxes: nothing is saved until a category is picked, so opening them cannot take a subject from anyone.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const show = (subjectId: string, on: boolean) =>
    setOpened((before) => {
      const next = new Set(before);
      if (on) next.add(subjectId);
      else next.delete(subjectId);
      return next;
    });
  const nameOf = (id: string) => subjects.find((s) => s.id === id)?.name ?? "Subject";
  // Only a class that has something set by category is worth copying.
  const sources = others.filter((o) => o.subjectRules.some((r) => r.categories.length > 0));
  const put = (subjectId: string, categories: SubjectRule["categories"]) =>
    sendJson(`/api/v1/academics/class-groups/${classGroup.id}/subject-categories`, "PUT", { subjectId, categories });
  const kept = (subjectId: string, categories: SubjectRule["categories"]) =>
    setRules((before) => before.map((r) => (r.subjectId === subjectId ? { ...r, categories } : r)));
  const tickedText = (n: number) => (n === 0 ? "" : ` ${n === 1 ? "1 pupil stays" : `${n} pupils stay`} ticked for it.`);
  const tickedIn = (reply: { data?: unknown }) => (reply.data as { ticked?: number } | undefined)?.ticked ?? 0;

  /// The subjects both classes study are set the way the other class has them, one save each: a refused subject is named and left as it was.
  async function copy() {
    const source = sources.find((o) => o.id === from);
    if (!source || busy) return;
    setBusy("copy");
    setError(null);
    setDone(null);
    const refused: string[] = [];
    let copied = 0;
    let ticked = 0;
    for (const rule of rules) {
      const theirs = source.subjectRules.find((r) => r.subjectId === rule.subjectId);
      if (!theirs || sameChoices(rule.categories, theirs.categories)) continue;
      const reply = await put(rule.subjectId, theirs.categories);
      if (!reply.ok) refused.push(`${nameOf(rule.subjectId)}: ${say(reply, "That didn't work.")}`);
      else {
        kept(rule.subjectId, theirs.categories);
        copied += 1;
        ticked += tickedIn(reply);
      }
    }
    setBusy(null);
    if (refused.length > 0) setError(refused.join(" "));
    if (copied > 0)
      setDone(
        `${copied} ${copied === 1 ? "subject" : "subjects"} copied from ${source.name}.${ticked ? ` Pupils who were taking them stay ticked.` : ""}`,
      );
    else if (refused.length === 0) setDone(`Nothing to change: the subjects both classes study are already set as in ${source.name}.`);
    if (copied > 0) onChanged();
  }

  async function save(subjectId: string, next: { categoryId: string; isOptional: boolean }[]) {
    if (busy) return;
    setBusy(subjectId);
    setError(null);
    setDone(null);
    const reply = await put(subjectId, next);
    setBusy(null);
    if (!reply.ok) return setError(`${nameOf(subjectId)}: ${say(reply, "That didn't work.")}`);
    kept(subjectId, next);
    const said = next.length === 0 ? `${nameOf(subjectId)} is for every arm.` : `${nameOf(subjectId)} is set by category.`;
    setDone(said + tickedText(tickedIn(reply)));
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
        of other categories, and arms with no category, do not study it, and it is left off their report cards.
      </p>
      {error && <Alert variant="error">{error}</Alert>}
      <div aria-live="polite" className="empty:hidden">
        {done && <Alert variant="success">{done}</Alert>}
      </div>
      {live.length > 0 && rules.length > 0 && sources.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <SelectField
              label="Copy from another class"
              value={from}
              disabled={busy !== null}
              onChange={(e) => setFrom(e.target.value)}
              options={[{ value: "", label: "Choose a class" }, ...sources.map((o) => ({ value: o.id, label: o.name }))]}
            />
          </div>
          <Button variant="secondary" disabled={busy !== null || from === ""} loading={busy === "copy"} onClick={() => void copy()}>
            Copy
          </Button>
        </div>
      )}
      {live.length === 0 ? (
        <p className="text-sm text-fg-muted">Make a category first (Classes, Categories).</p>
      ) : rules.length === 0 ? (
        <p className="text-sm text-fg-muted">This class studies no subjects yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {rules.map((rule) => {
            const saved = rule.categories.length > 0;
            const byCategory = saved || opened.has(rule.subjectId);
            return (
              <li key={rule.subjectId} className="space-y-2 px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-fg">{nameOf(rule.subjectId)}</p>
                  <Button
                    variant="secondary"
                    disabled={busy !== null}
                    loading={busy === rule.subjectId}
                    aria-pressed={!byCategory}
                    onClick={() => {
                      show(rule.subjectId, !byCategory);
                      if (saved) void save(rule.subjectId, []);
                    }}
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
                {byCategory && !saved && <p className="text-xs text-fg-muted">Every arm still studies it until you pick a category.</p>}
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
