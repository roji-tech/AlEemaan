"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { getJson } from "@/components/auth/postJson";
import type { ActivityItem } from "@/lib/activity/service";

// The list of the activity log (task 0197): filters on top, newest first, more on request. What each entry changed is folded away until asked for.

const API = "/api/v1/activity";
type Filters = { action: string; actor: string; from: string; to: string };
const NONE: Filters = { action: "", actor: "", from: "", to: "" };
type Kind = { action: string; label: string };
type Page = { key: string; items: ActivityItem[]; next: string | null };

const queryOf = (f: Filters) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(f)) if (value.trim()) params.set(key, value.trim());
  return params.toString();
};

/// "StudentRecord" is read as "Student record".
const kindOfThing = (type: string) => {
  const words = type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words[0]!.toUpperCase() + words.slice(1);
};

export function ActivityView({ timeZone }: { timeZone: string }) {
  const [filters, setFilters] = useState<Filters>(NONE);
  // Typing a name asks once it pauses, not for every letter.
  const [actor, setActor] = useState("");
  const [kinds, setKinds] = useState<Kind[]>([]);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setActor(filters.actor), 300);
    return () => clearTimeout(timer);
  }, [filters.actor]);

  const query = queryOf({ ...filters, actor });
  const when = useMemo(() => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }), [timeZone]);

  useEffect(() => {
    const stop = new AbortController();
    void getJson(`${API}?${query}`, stop.signal).then((reply) => {
      if (stop.signal.aborted) return;
      if (!reply.ok) return setError(reply.message ?? "Couldn't load the log.");
      const data = reply.data as unknown as { items: ActivityItem[]; actions?: Kind[] };
      setError(null);
      if (data.actions) setKinds(data.actions);
      setPage({ key: query, items: data.items, next: (reply.meta?.nextCursor as string | null) ?? null });
    });
    return () => stop.abort();
  }, [query]);

  async function loadMore() {
    if (!page?.next || more) return;
    setMore(true);
    const reply = await getJson(`${API}?${query}${query ? "&" : ""}after=${page.next}`);
    setMore(false);
    if (!reply.ok) return setError(reply.message ?? "Couldn't load the log.");
    const data = reply.data as unknown as { items: ActivityItem[] };
    // Only onto the list it belongs to: the filters may have changed while it was on its way.
    setPage((now) =>
      now && now.key === query
        ? { key: query, items: [...now.items, ...data.items], next: (reply.meta?.nextCursor as string | null) ?? null }
        : now,
    );
  }

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  // The list on screen answers an earlier question until the new one arrives.
  const current = page?.key === query ? page : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField
          label="Action"
          value={filters.action}
          onChange={(e) => set({ action: e.target.value })}
          options={[{ value: "", label: "Every action" }, ...kinds.map((k) => ({ value: k.action, label: k.label }))]}
        />
        <TextField
          label="Person"
          type="search"
          value={filters.actor}
          onChange={(e) => set({ actor: e.target.value })}
          placeholder="Name or e-mail"
          autoComplete="off"
        />
        <TextField label="From" type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} />
        <TextField label="To" type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} />
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      {current === null ? (
        !error && <p className="text-sm text-fg-muted">Loading…</p>
      ) : current.items.length === 0 ? (
        <p role="status" className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-fg-muted">
          {query ? "Nothing matches." : "Nothing recorded yet."}
        </p>
      ) : (
        <ul aria-label="Activity" className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {current.items.map((item) => (
            <li key={item.id} className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <p className="font-semibold text-fg">{item.label}</p>
                <time dateTime={item.at} className="text-xs text-fg-muted">
                  {when.format(new Date(item.at))}
                </time>
              </div>
              <p className="text-sm wrap-break-word text-fg-2">
                {item.actor.name} <span className="text-fg-muted">on {kindOfThing(item.target.type).toLowerCase()}</span> {item.target.name}
              </p>
              {(item.before !== null || item.after !== null || item.reason) && (
                <details className="mt-1">
                  <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-md text-sm font-semibold text-brand-fg focus-visible:outline-2 focus-visible:outline-ring">
                    What changed
                  </summary>
                  <div className="space-y-2 text-xs">
                    {item.reason && <p className="text-fg">Reason: {item.reason}</p>}
                    {[
                      ["Before", item.before],
                      ["After", item.after],
                    ].map(([name, value]) =>
                      value === null ? null : (
                        <div key={name as string}>
                          <p className="font-semibold text-fg-muted">{name as string}</p>
                          <pre className="mt-1 rounded-xl bg-surface-2 p-3 break-all whitespace-pre-wrap text-fg">
                            {JSON.stringify(value, null, 2)}
                          </pre>
                        </div>
                      ),
                    )}
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}

      {current?.next && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={loadMore} loading={more}>
            Show more
          </Button>
        </div>
      )}
    </div>
  );
}
