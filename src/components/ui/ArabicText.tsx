// A stored Arabic name shown beside the English one (task 0138): its own direction and language, isolated so it never reorders the words around it. Nothing when there is none.
export function ArabicText({ value, className = "" }: { value: string | null | undefined; className?: string }) {
  if (!value) return null;
  return (
    <span lang="ar" dir="rtl" className={`[unicode-bidi:isolate] ${className}`}>
      {value}
    </span>
  );
}
