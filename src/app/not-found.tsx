import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

// What an address that does not exist shows (task 0197). The framework's own page styles itself inline, which the Content-Security-Policy refuses, so it came out unstyled.
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-7 text-center shadow-card">
        <h1 className="text-lg font-bold text-fg">Page not found</h1>
        <p className="mt-2 text-sm text-fg-muted">There is nothing at this address.</p>
        <Link
          href="/"
          prefetch={false}
          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-strong px-5 text-sm font-semibold text-white hover:bg-brand-strong-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Go to the start page
        </Link>
      </div>
    </main>
  );
}
