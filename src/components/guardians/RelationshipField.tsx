"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { RELATIONSHIP_OPTIONS, type Relationship } from "./model";
import { NOTE_MAX, NOTE_MIN } from "@/lib/guardians/relationship-note";

// The relationship of a guardian to a pupil (task 0189 D3): Mother, Father, Guardian, or Other, and for Other a few words ("Uncle", "Grandmother").

const CHOICES = (none: string) => [{ value: "", label: none }, ...RELATIONSHIP_OPTIONS];
const tooShort = (note: string) => note.trim().length > 0 && note.trim().length < NOTE_MIN;
const SHORT = "Say the relationship in a few words.";

/// For a relationship still being filled in (a form): the choice and, for Other, its words, held by the form.
export function RelationshipField({
  label,
  value,
  note,
  onChange,
  disabled,
  none = "Not said",
}: {
  label: string;
  value: "" | Relationship;
  note: string;
  onChange: (value: "" | Relationship, note: string) => void;
  disabled?: boolean;
  none?: string;
}) {
  return (
    <div className="space-y-2">
      <SelectField
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as "" | Relationship, e.target.value === "OTHER" ? note : "")}
        options={CHOICES(none)}
        disabled={disabled}
      />
      {value === "OTHER" && (
        <TextField
          label={`${label}: in words (optional)`}
          value={note}
          onChange={(e) => onChange(value, e.target.value)}
          maxLength={NOTE_MAX}
          autoComplete="off"
          error={tooShort(note) ? SHORT : undefined}
          disabled={disabled}
        />
      )}
    </div>
  );
}

/// For a relationship that is already saved: choosing Mother, Father, Guardian or none saves at once; choosing Other asks for the words first and saves with its own button.
export function SavedRelationship({
  label,
  relationship,
  note,
  onSave,
  disabled,
}: {
  label: string;
  relationship: Relationship | null;
  note: string | null;
  onSave: (relationship: Relationship | null, note: string | null) => void;
  disabled?: boolean;
}) {
  const [pick, setPick] = useState<"" | Relationship>(relationship ?? "");
  const [words, setWords] = useState(note ?? "");
  const unchanged = pick === (relationship ?? "") && words.trim() === (note ?? "");
  return (
    <div className="space-y-2">
      <SelectField
        label={label}
        value={pick}
        onChange={(e) => {
          const next = e.target.value as "" | Relationship;
          setPick(next);
          if (next !== "OTHER") onSave(next || null, null);
        }}
        options={CHOICES("Not said")}
        disabled={disabled}
      />
      {pick === "OTHER" && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <TextField
              label={`${label}: in words (optional)`}
              value={words}
              onChange={(e) => setWords(e.target.value)}
              maxLength={NOTE_MAX}
              autoComplete="off"
              error={tooShort(words) ? SHORT : undefined}
              disabled={disabled}
            />
          </div>
          <Button
            variant="secondary"
            disabled={disabled || unchanged || tooShort(words)}
            onClick={() => onSave("OTHER", words.trim() || null)}
          >
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
