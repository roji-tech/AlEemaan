"use client";

import { ArabicTextField } from "@/components/ui/ArabicTextField";
import { SelectField } from "@/components/ui/SelectField";

// A branch's Arabic name and which names lead in it (task 0201): the same two controls on "New branch" and "Rename". The second is about every name in the branch, so it stands
// whether or not the branch itself has an Arabic name. Null follows the school.
const CHOICES = [
  { value: "school", label: "As the school has it" },
  { value: "arabic", label: "Arabic first" },
  { value: "english", label: "English first" },
];
const toChoice = (leads: boolean | null) => (leads === null ? "school" : leads ? "arabic" : "english");
const toLeads = (choice: string) => (choice === "school" ? null : choice === "arabic");

export function BranchNameFields({
  arabicText,
  arabicLeads,
  onArabicText,
  onArabicLeads,
  disabled,
}: {
  arabicText: string;
  arabicLeads: boolean | null;
  onArabicText: (value: string) => void;
  onArabicLeads: (value: boolean | null) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <ArabicTextField value={arabicText} onChange={onArabicText} disabled={disabled} hint="Optional. Shown with the English name." />
      <SelectField
        label="Names in this branch"
        value={toChoice(arabicLeads)}
        onChange={(event) => onArabicLeads(toLeads(event.target.value))}
        options={CHOICES}
        disabled={disabled}
        hint="Which comes first where a name has an Arabic form."
      />
    </>
  );
}
