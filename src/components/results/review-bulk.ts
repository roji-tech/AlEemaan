// Review's bulk actions (task 0177): one action applied to every card of a class, of a subject, or of the whole term. Pure, so the rules are tested without a browser. The server still decides
// everything (who may, from which status, "not your own entries"); this only gathers the right result ids and cuts them into batches the transition route accepts.

/// What the queue knows of one card: its results' ids by status (the same shape the queue route returns).
export type BulkRow = { ids: Record<string, string[]>; awaitingDepartment?: number };

export type BulkDef = {
  /// The transition route's action name.
  action: "approve" | "return" | "publish" | "revert" | "lock" | "unlock";
  label: string;
  /// The statuses the action starts from; the results in any other status are left alone.
  from: readonly string[];
  /// What the count in the menu counts ("12 submitted").
  noun: string;
  /// Past tense, for the notice after it ran.
  done: string;
  /// Unlock asks for a reason and is an administrator's alone.
  needsReason?: boolean;
  adminOnly?: boolean;
};

/// In the order the menu offers them: the forward steps first, then the steps back.
export const BULK_ACTIONS: readonly BulkDef[] = [
  { action: "approve", label: "Approve", from: ["SUBMITTED"], noun: "submitted", done: "approved" },
  { action: "publish", label: "Publish", from: ["APPROVED"], noun: "approved", done: "published" },
  { action: "lock", label: "Lock", from: ["PUBLISHED"], noun: "published", done: "locked" },
  { action: "return", label: "Return to teacher", from: ["SUBMITTED"], noun: "submitted", done: "returned to the teacher" },
  { action: "revert", label: "Send back for review", from: ["APPROVED"], noun: "approved", done: "sent back for review" },
  {
    action: "unlock",
    label: "Unlock",
    from: ["PUBLISHED", "LOCKED"],
    noun: "published or locked",
    done: "unlocked",
    needsReason: true,
    adminOnly: true,
  },
];

export const bulkDef = (action: BulkDef["action"]): BulkDef => BULK_ACTIONS.find((d) => d.action === action)!;

/// The most results the transition route takes in one call (`transitionInput`); a bigger job is sent in several calls.
export const TRANSITION_LIMIT = 500;

/// Approving leaves out a card that still waits for the head of department's review (task 0126): the server would refuse the whole batch because of it.
export function eligibleRows<T extends BulkRow>(rows: readonly T[], def: BulkDef): T[] {
  return def.action === "approve" ? rows.filter((r) => !((r.awaitingDepartment ?? 0) > 0)) : [...rows];
}

/// Every result id the action would touch among these cards, in card order.
export function bulkIds(rows: readonly BulkRow[], def: BulkDef): string[] {
  return eligibleRows(rows, def).flatMap((r) => def.from.flatMap((status) => r.ids[status] ?? []));
}

/// The actions that have something to do here, with how many results each would touch. Unlock is left out unless `mayUnlock`.
export function bulkOptions(rows: readonly BulkRow[], mayUnlock: boolean): { def: BulkDef; count: number }[] {
  return BULK_ACTIONS.filter((d) => !d.adminOnly || mayUnlock)
    .map((def) => ({ def, count: bulkIds(rows, def).length }))
    .filter((o) => o.count > 0);
}

/// The ids cut into batches of at most `limit`, a card's results kept together where they fit (each batch is all or nothing on the server, so fewer split cards means a cleaner stop).
export function bulkBatches(rows: readonly BulkRow[], def: BulkDef, limit: number = TRANSITION_LIMIT): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length) batches.push(current);
    current = [];
  };
  for (const row of rows) {
    const ids = bulkIds([row], def);
    if (ids.length === 0) continue;
    if (ids.length > limit) {
      flush();
      for (let i = 0; i < ids.length; i += limit) batches.push(ids.slice(i, i + limit));
      continue;
    }
    if (current.length + ids.length > limit) flush();
    current.push(...ids);
  }
  flush();
  return batches;
}
