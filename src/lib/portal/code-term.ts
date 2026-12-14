// The rule of task 0186 D1, pure (no database): does a code made for these terms still open a child of this branch, and how a screen says it.

export type CodeState = "NONE" | "CURRENT" | "PARTLY" | "ENDED";
export type CodeStatus = { state: CodeState; term: string | null };

/// Does a code made for `codeTermIds` open a child whose branch's current term is `current`? A branch with no current term opens nothing.
export const codeOpens = (codeTermIds: readonly (string | null)[], current: string | undefined): boolean =>
  current !== undefined && codeTermIds.includes(current);

/// A code as a screen shows it, over the branches it should open: none made, good for all of them, for some (a child joined another branch since), or ended. `term` names the current
/// terms it is good for.
export function codeStatusOf(
  made: boolean,
  codeTermIds: readonly (string | null)[],
  branchIds: readonly string[],
  current: ReadonlyMap<string, { id: string; label: string }>,
): CodeStatus {
  if (!made) return { state: "NONE", term: null };
  const branches = [...new Set(branchIds)];
  const open = branches.filter((b) => codeOpens(codeTermIds, current.get(b)?.id));
  if (open.length === 0) return { state: "ENDED", term: null };
  const term = [...new Set(open.map((b) => current.get(b)!.label))].join(", ");
  return { state: open.length === branches.length ? "CURRENT" : "PARTLY", term };
}
