import Link from "next/link";
import { PageHeader } from "@/components/shell/PageHeader";
import { ArrowLeftIcon } from "@/components/ui/icons";

// What a signed-in person sees for something that does not exist OR that they may not open: the same words for both, so the page says nothing about whether it exists.
// The app's own page, because Next's built-in one carries an inline style that the content-security policy refuses.
export default function NotFound() {
  return (
    <div className="space-y-4">
      <PageHeader title="Not found" />
      <p className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-fg-muted">
        We could not find that page. It may not exist, or it may not be one you can open.
      </p>
      <Link
        href="/dashboard"
        className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-brand-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
        Overview
      </Link>
    </div>
  );
}
