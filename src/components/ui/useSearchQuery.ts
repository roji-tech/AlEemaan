"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

export const SEARCH_PARAM = "q";
const LONGEST = 100;
/// Written a moment after typing stops: a browser limits how often the address may be rewritten.
const DELAY_MS = 250;

/// A list's search box, kept in the address as `?q=` (task 0139), so a reload, a bookmark and a link sent to a colleague show the same search. Returns the same pair as `useState`. It
/// starts from `initial` (what a link asked for) or the address; the address then mirrors the box, in place (`replaceState`, as `?tab=` does), and a `q` changed by something else (a link
/// on the same page, another tab chosen) is taken into the box. Every other parameter is kept; choosing another tab drops `q` (`withTab`), because a search belongs to the list it was
/// typed in.
///
/// ONE box may own `?q=` at a time: a component that stays mounted while another list is on screen passes `enabled: false` meanwhile (it keeps its search, and writes it back later).
export function useSearchQuery(initial = "", enabled = true): [string, (value: string) => void] {
  const params = useSearchParams();
  const inAddress = params.get(SEARCH_PARAM) ?? "";
  const [value, setValue] = useState(() => (enabled ? (initial || inAddress).slice(0, LONGEST) : ""));
  /// The `q` this box last saw or wrote; `null` while another list owns the address.
  const known = useRef<string | null>(enabled ? inAddress : null);

  useEffect(() => {
    if (!enabled) {
      known.current = null;
      return;
    }
    if (known.current !== null && inAddress !== known.current) {
      known.current = inAddress;
      setValue(inAddress.slice(0, LONGEST));
      return;
    }
    known.current = inAddress;
    if (inAddress === value) return;
    const timer = setTimeout(() => {
      const next = new URLSearchParams(window.location.search);
      if (value) next.set(SEARCH_PARAM, value);
      else next.delete(SEARCH_PARAM);
      const text = next.toString();
      known.current = value;
      window.history.replaceState(null, "", `${window.location.pathname}${text ? `?${text}` : ""}${window.location.hash}`);
    }, DELAY_MS);
    return () => clearTimeout(timer);
  }, [value, inAddress, enabled]);

  return [value, setValue];
}
