import { useId } from "react";

// A short choice shown as buttons side by side: one tap, every option in sight. Native radio buttons underneath, so the keyboard and screen readers get a normal radio group named by the
// label. For two or three short options; longer lists stay a SelectField.
export function SegmentedField({
  label,
  name,
  value,
  options,
  onChange,
  error,
  disabled,
  wrap,
}: {
  label: string;
  name: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  error?: string | null;
  disabled?: boolean;
  /// Six or so options: three to a row on a phone, all in one row from the small breakpoint up.
  wrap?: boolean;
}) {
  const errorId = useId();
  return (
    <fieldset disabled={disabled} aria-describedby={error ? errorId : undefined} className="min-w-0">
      <legend className="mb-1.5 text-sm font-semibold text-fg">{label}</legend>
      <div
        className={`grid gap-1 rounded-xl border border-line-strong bg-surface-2 p-1 ${wrap ? "grid-cols-3 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none" : "auto-cols-fr grid-flow-col"}`}
      >
        {options.map((option) => (
          <label key={option.value} className="min-w-0 cursor-pointer">
            <input
              type="radio"
              className="peer sr-only"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span
              className={`flex min-h-10 items-center justify-center rounded-lg px-2 text-center text-sm font-semibold transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring motion-reduce:transition-none ${value === option.value ? "bg-brand-strong text-white" : "text-fg-2 hover:bg-surface"}`}
            >
              {option.label}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-xs font-medium text-danger-text">
          {error}
        </p>
      )}
    </fieldset>
  );
}
