import Link from "next/link";

/// The "Preview" and "Preview all" links of the two template tabs (task 0160), drawn like a secondary button.
export function PreviewLink({ query, label, children }: { query: Record<string, string>; label?: string; children: string }) {
  return (
    <Link
      href={`/results/preview?${new URLSearchParams(query)}`}
      aria-label={label}
      className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line-strong bg-surface px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {children}
    </Link>
  );
}
