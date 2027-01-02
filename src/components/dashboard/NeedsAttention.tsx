import Link from "next/link";
import { needsAttention, type AttentionItem } from "@/lib/dashboard/attention";

// "Needs attention" on the overview (task 0199): what is waiting for this person, each line with the way to clear it. Rendered behind Suspense, so the overview does not wait for the
// counts; a failure to count is said in its place and never takes the overview down with it.

const SHOWN = 6;

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <section aria-labelledby="attention-heading">
      <h2 id="attention-heading" className="text-sm font-semibold tracking-wider text-fg-muted uppercase">
        Needs attention
      </h2>
      {children}
    </section>
  );
}

export function NeedsAttentionWaiting() {
  return (
    <Frame>
      <p role="status" className="mt-4 rounded-2xl border border-line bg-surface p-4 text-sm text-fg-muted shadow-card">
        Checking what needs your attention…
      </p>
    </Frame>
  );
}

function Line({ item }: { item: AttentionItem }) {
  const what = `attention-${item.key}`;
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p id={what} className="font-semibold text-fg">
          {item.title} {item.branch && <span className="font-normal text-fg-muted">in {item.branch}</span>}
        </p>
        <p className="mt-0.5 text-sm text-fg-muted">{item.why}</p>
      </div>
      <Link
        href={item.href}
        prefetch={false}
        aria-describedby={what}
        className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-fg transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {item.cta}
      </Link>
    </li>
  );
}

/// `admin`: an administrator is told when nothing is waiting; anyone else is shown no section at all.
export async function NeedsAttention({ userId, admin }: { userId: string; admin: boolean }) {
  let items: AttentionItem[];
  try {
    items = await needsAttention(userId);
  } catch (error) {
    console.error("needs attention: could not count", error);
    return (
      <Frame>
        <p role="alert" className="mt-4 rounded-2xl border border-line bg-surface p-4 text-sm text-fg-muted shadow-card">
          What is waiting for you could not be checked just now. Reload the page to try again.
        </p>
      </Frame>
    );
  }
  if (items.length === 0) {
    return admin ? (
      <Frame>
        <p className="mt-4 rounded-2xl border border-ok-line bg-ok-bg p-4 text-sm text-ok-fg">Nothing is waiting for you.</p>
      </Frame>
    ) : null;
  }
  const rest = items.slice(SHOWN);
  return (
    <Frame>
      <ul className="mt-4 space-y-3">
        {items.slice(0, SHOWN).map((item) => (
          <Line key={item.key} item={item} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="mt-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md text-sm font-semibold text-brand-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            Show {rest.length} more
          </summary>
          <ul className="mt-3 space-y-3">
            {rest.map((item) => (
              <Line key={item.key} item={item} />
            ))}
          </ul>
        </details>
      )}
    </Frame>
  );
}
