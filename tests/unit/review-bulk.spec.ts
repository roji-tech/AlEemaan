import { expect, test } from "@playwright/test";
import {
  BULK_ACTIONS,
  TRANSITION_LIMIT,
  bulkBatches,
  bulkDef,
  bulkIds,
  bulkOptions,
  type BulkRow,
} from "../../src/components/results/review-bulk";

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const rows: BulkRow[] = [
  { ids: { SUBMITTED: ids("s", 3), APPROVED: ids("a", 2) } },
  { ids: { APPROVED: ids("b", 4), PUBLISHED: ids("p", 5) } },
  { ids: { LOCKED: ids("l", 2), PUBLISHED: ids("q", 1) } },
];

test.describe("Review bulk actions (task 0177)", () => {
  test("an action gathers only the results in the statuses it starts from, card by card", () => {
    expect(bulkIds(rows, bulkDef("publish"))).toEqual([...ids("a", 2), ...ids("b", 4)]);
    expect(bulkIds(rows, bulkDef("lock"))).toEqual([...ids("p", 5), ...ids("q", 1)]);
    // card by card: the third card's published result comes before its locked ones
    expect(bulkIds(rows, bulkDef("unlock"))).toEqual([...ids("p", 5), ...ids("q", 1), ...ids("l", 2)]);
    expect(bulkIds(rows, bulkDef("approve"))).toEqual(ids("s", 3));
    expect(bulkIds([], bulkDef("publish"))).toEqual([]);
  });

  test("the menu offers only what has something to do, with the count, and keeps Unlock to an administrator", () => {
    const names = (mayUnlock: boolean) => bulkOptions(rows, mayUnlock).map((o) => `${o.def.action} ${o.count}`);
    expect(names(true)).toEqual(["approve 3", "publish 6", "lock 6", "return 3", "revert 6", "unlock 8"]);
    expect(names(false)).toEqual(["approve 3", "publish 6", "lock 6", "return 3", "revert 6"]);
    expect(bulkOptions([{ ids: { DRAFT: ["d1"] } }], true)).toEqual([]); // drafts have no review action
    expect(bulkOptions([], true)).toEqual([]);
  });

  test("approving leaves out a card that still waits for the head of department; the other actions do not care", () => {
    const waiting: BulkRow[] = [
      { ids: { SUBMITTED: ids("w", 2) }, awaitingDepartment: 2 },
      { ids: { SUBMITTED: ids("r", 3) }, awaitingDepartment: 0 },
    ];
    expect(bulkIds(waiting, bulkDef("approve"))).toEqual(ids("r", 3));
    expect(bulkIds(waiting, bulkDef("return"))).toHaveLength(5);
    expect(bulkOptions([waiting[0]], true).map((o) => o.def.action)).toEqual(["return"]);
  });

  test("only unlock needs a reason and an administrator; every other action maps to the route's own action name", () => {
    expect(BULK_ACTIONS.filter((d) => d.needsReason || d.adminOnly).map((d) => d.action)).toEqual(["unlock"]);
    expect(BULK_ACTIONS.map((d) => d.action)).toEqual(["approve", "publish", "lock", "return", "revert", "unlock"]);
  });

  test("a big job is cut into batches the route accepts, nothing lost or repeated, a card kept whole where it fits", () => {
    const big: BulkRow[] = [
      { ids: { PUBLISHED: ids("x", 300) } },
      { ids: { PUBLISHED: ids("y", 300) } }, // does not fit with the first: a new batch
      { ids: { PUBLISHED: ids("z", 1200) } }, // bigger than one call: split
      { ids: { APPROVED: ids("n", 5) } }, // not a lock candidate: left out
    ];
    const batches = bulkBatches(big, bulkDef("lock"));
    expect(batches.every((b) => b.length > 0 && b.length <= TRANSITION_LIMIT)).toBe(true);
    expect(batches.map((b) => b.length)).toEqual([300, 300, 500, 500, 200]);
    const flat = batches.flat();
    expect(flat).toHaveLength(1800);
    expect(new Set(flat).size).toBe(1800);
    expect(batches[0][0]).toBe("x0");
    expect(bulkBatches([], bulkDef("lock"))).toEqual([]);
    expect(bulkBatches(rows, bulkDef("publish"), 4).map((b) => b.length)).toEqual([2, 4]); // the 2 of the first card, then the 4 of the second
  });
});
