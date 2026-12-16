"use client";

import { useEffect, useId, useState } from "react";
import { GENERIC_ERROR, getJson } from "@/components/auth/postJson";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import type { GuardianCard, GuardianMatch } from "./model";

// Choosing a guardian who is already here (task 0192): a button that drops down a list of guardians, each with their name and phone number, narrowed by typing. The list is the
// Guardians tab's own search, so it holds only guardians in the caller's reach.

const SHOWN = 20;

/// What the dialog keeps about a guardian once chosen. A card names only a child or two, so the rest are counted.
const toMatch = (g: GuardianCard): GuardianMatch => ({
  id: g.id,
  name: g.name,
  phone: g.phone,
  email: g.email,
  children: [...g.kids.map((k) => k.name), ...(g.children > g.kids.length ? [`${g.children - g.kids.length} others`] : [])],
  otherBranches: g.otherBranches,
});

export function GuardianDropdown({
  onChoose,
  exclude = [],
  disabled = false,
}: {
  onChoose: (guardian: GuardianMatch) => void;
  /// Guardians chosen elsewhere on the same form (task 0193): not offered again.
  exclude?: string[];
  disabled?: boolean;
}) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const asked = q.trim();
  // The answer is kept with the words it answers, so an older one is never shown under newer words.
  const [answer, setAnswer] = useState<{ q: string; guardians: GuardianCard[]; total: number; error: string | null } | null>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const timer = setTimeout(
      async () => {
        const reply = await getJson(`/api/v1/guardians?limit=${SHOWN}${asked ? `&q=${encodeURIComponent(asked)}` : ""}`);
        if (stale) return;
        setAnswer(
          reply.ok
            ? {
                q: asked,
                guardians: reply.data!.guardians as GuardianCard[],
                total: Number(reply.meta?.total ?? 0),
                error: null,
              }
            : { q: asked, guardians: [], total: 0, error: reply.message ?? GENERIC_ERROR },
        );
      },
      asked ? 300 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, asked]);

  const found = open && answer?.q === asked ? answer : null;
  const offered = (found?.guardians ?? []).filter((g) => !exclude.includes(g.id));

  return (
    <div
      className="space-y-2"
      // Escape closes the list, not the dialog around it.
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <Button variant="secondary" disabled={disabled} aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
        Choose an existing guardian <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </Button>
      {open && (
        <div id={panel} className="space-y-2 rounded-xl border border-line-strong p-3">
          <TextField
            label="Search guardians"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            // Enter searches as typing does; it must not send the form around this box.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            maxLength={100}
            autoComplete="off"
            autoFocus
            data-no-initial-focus
            hint="Name, phone number or e-mail."
          />
          <p className="sr-only" role="status">
            {found && !found.error ? `${found.total} ${found.total === 1 ? "guardian" : "guardians"} found` : ""}
          </p>
          {!found && <p className="text-sm text-fg-muted">Looking…</p>}
          {found?.error && <p className="text-sm text-danger-fg">{found.error}</p>}
          {found && !found.error && offered.length === 0 && (
            <p className="text-sm text-fg-muted">{asked ? "No guardian matches." : "No guardian yet."}</p>
          )}
          {offered.length > 0 && (
            <ul aria-label="Existing guardians" className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {offered.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => (setOpen(false), setQ(""), onChoose(toMatch(g)))}
                    className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="text-sm font-semibold wrap-break-word text-fg">{g.name}</span>
                    <span className="text-xs break-all text-fg-muted">{g.phone ?? g.email ?? "No phone or e-mail"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {found && found.total > found.guardians.length && (
            <p className="text-xs text-fg-muted">
              Showing {found.guardians.length} of {found.total}. Type to narrow the list.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
