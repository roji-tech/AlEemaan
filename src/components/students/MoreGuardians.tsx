"use client";

import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { sendJson } from "@/components/auth/postJson";
import { say } from "@/components/academics/common";
import type { Relationship } from "@/components/guardians/model";
import { RelationshipField } from "@/components/guardians/RelationshipField";

// The guardians beyond the main one on the New student form (task 0187). The pupil is registered first; each of these is then added through the pupil's own guardians route, which checks
// the authority and reuses a guardian already known by that phone and name.

export const MORE_GUARDIANS_MAX = 4;

export type ExtraGuardian = {
  key: number;
  name: string;
  phone: string;
  email: string;
  relationship: "" | Relationship;
  relationshipNote: string;
  problems: { name?: string; phone?: string };
};

const filled = (g: ExtraGuardian) => Boolean(g.name.trim() || g.phone.trim() || g.email.trim());

/// What is missing in each filled row; `ok` when nothing is. A row left wholly empty is not a guardian and is not a mistake.
export function checkExtras(rows: ExtraGuardian[]): { ok: boolean; rows: ExtraGuardian[] } {
  const checked = rows.map((g) => ({
    ...g,
    problems: filled(g)
      ? {
          name: g.name.trim().length < 2 ? "Write the guardian's name." : undefined,
          phone: !g.phone.trim() && !g.email.trim() ? "Give the guardian's phone number or e-mail address." : undefined,
        }
      : {},
  }));
  return { ok: checked.every((g) => !g.problems.name && !g.problems.phone), rows: checked };
}

/// Adds them to the registered pupil, one after another. Returns a sentence for each that could not be added.
export async function addExtras(studentId: string, rows: ExtraGuardian[]): Promise<string[]> {
  const failed: string[] = [];
  for (const g of rows.filter(filled)) {
    const reply = await sendJson(`/api/v1/students/${studentId}/guardians`, "POST", {
      name: g.name.trim(),
      phone: g.phone.trim() || null,
      email: g.email.trim() || null,
      ...(g.relationship ? { relationship: g.relationship } : {}),
      ...(g.relationship === "OTHER" && g.relationshipNote.trim() ? { relationshipNote: g.relationshipNote.trim() } : {}),
    });
    if (!reply.ok) failed.push(`${g.name.trim()} was not added as a guardian (${say(reply, "that didn't work")})`);
  }
  return failed;
}

export function MoreGuardians({
  rows,
  onChange,
  disabled,
}: {
  rows: ExtraGuardian[];
  onChange: (rows: ExtraGuardian[]) => void;
  disabled: boolean;
}) {
  const set = (key: number, field: "name" | "phone" | "email", value: string) =>
    onChange(rows.map((g) => (g.key === key ? { ...g, [field]: value, problems: {} } : g)));
  const setRelationship = (key: number, relationship: "" | Relationship, relationshipNote: string) =>
    onChange(rows.map((g) => (g.key === key ? { ...g, relationship, relationshipNote } : g)));
  return (
    <div className="space-y-3">
      {rows.map((g, i) => (
        <fieldset key={g.key} className="space-y-4 rounded-2xl border border-line p-4">
          <legend className="px-1 text-sm font-semibold text-fg">Guardian {i + 2}</legend>
          <TextField
            label="Name"
            value={g.name}
            onChange={(e) => set(g.key, "name", e.target.value)}
            error={g.problems.name}
            maxLength={100}
            autoComplete="off"
            disabled={disabled}
          />
          <TextField
            label="Phone"
            inputMode="tel"
            value={g.phone}
            onChange={(e) => set(g.key, "phone", e.target.value)}
            error={g.problems.phone}
            maxLength={40}
            autoComplete="off"
            disabled={disabled}
          />
          <TextField
            label="Email"
            inputMode="email"
            value={g.email}
            onChange={(e) => set(g.key, "email", e.target.value)}
            maxLength={254}
            autoComplete="off"
            disabled={disabled}
          />
          <RelationshipField
            label="Relationship (optional)"
            value={g.relationship}
            note={g.relationshipNote}
            onChange={(relationship, note) => setRelationship(g.key, relationship, note)}
            disabled={disabled}
          />
          <div className="flex justify-end">
            <Button
              variant="ghost"
              onClick={() => onChange(rows.filter((other) => other.key !== g.key))}
              disabled={disabled}
              aria-label={`Remove guardian ${i + 2}`}
            >
              Remove
            </Button>
          </div>
        </fieldset>
      ))}
      {rows.length < MORE_GUARDIANS_MAX && (
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() =>
            onChange([
              ...rows,
              { key: (rows.at(-1)?.key ?? 0) + 1, name: "", phone: "", email: "", relationship: "", relationshipNote: "", problems: {} },
            ])
          }
        >
          Add another guardian
        </Button>
      )}
    </div>
  );
}
