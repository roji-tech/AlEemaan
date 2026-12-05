// Which result templates (and class grade-scale choices) rely on a scheme or grade scale (task 0158). A reference follows newer versions, so a version is used by whatever names it OR an older
// version it replaced; a version that was itself replaced is used by nothing (its users follow the newer one). Pure.

export type Versioned = { id: string; supersedesId: string | null };
export type Use = { ref: string; name: string };

export function usedBy(versions: readonly Versioned[], uses: readonly Use[]): (id: string) => string[] {
  const previous = new Map(versions.map((v) => [v.id, v.supersedesId]));
  const replaced = new Set(versions.map((v) => v.supersedesId));
  return (id) => {
    if (replaced.has(id)) return [];
    const chain = new Set<string>();
    for (let at: string | null | undefined = id; at && !chain.has(at); at = previous.get(at)) chain.add(at);
    return [...new Set(uses.filter((u) => chain.has(u.ref)).map((u) => u.name))].sort((a, b) => a.localeCompare(b));
  };
}

/// `"A"`, `"A" and "B"`, `"A", "B" and "C"`.
export function quoted(names: readonly string[]): string {
  const q = names.map((n) => `"${n}"`);
  return q.length < 2 ? (q[0] ?? "") : `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}`;
}
