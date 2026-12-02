"use client";

import { ARABIC_TEXT_LABEL, ARABIC_TEXT_MAX } from "@/lib/arabic-text";
import { TextField } from "./TextField";

// The optional "Arabic name" box (task 0138): typed right to left, never required. One component, so every form asks for it in the same words.
export function ArabicTextField({
  value,
  onChange,
  disabled,
  error,
  hint = "Optional. Printed on the Arabic report sheet.",
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string | null;
  hint?: string;
  /// What shows while the box is empty (a branch subject shows its catalogue entry's text).
  placeholder?: string;
}) {
  return (
    <TextField
      label={`${ARABIC_TEXT_LABEL} (optional)`}
      name="arabicText"
      lang="ar"
      dir="rtl"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      maxLength={ARABIC_TEXT_MAX}
      disabled={disabled}
      error={error}
      hint={hint}
      placeholder={placeholder}
      autoComplete="off"
    />
  );
}
