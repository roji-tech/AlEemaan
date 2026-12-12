import { test, expect } from "@playwright/test";
import { earlierLooks, lookWords, readLook, sameLook, type Look } from "../../src/lib/results/template-looks-rules";

// Task 0184: earlier looks of a result template, read from the audit rows a change of look already writes.

const look = (layoutCode: string | null, layoutOptions?: Record<string, unknown>) => ({ layoutCode, layoutOptions });
const row = (at: string, before: unknown, after: unknown, by = "Ada") => ({ at, by, before, after });

test.describe("reading a stored look", () => {
  test("a card and its switches; unknown keys and non-boolean values are dropped", () => {
    expect(readLook(look("BASIC", { logo: true, eachCa: false, bogus: true, classArm: "yes" }))).toEqual({
      layoutCode: "BASIC",
      options: { logo: true, eachCa: false },
    });
  });
  test("no card of its own has no switches; a missing options object is fine", () => {
    expect(readLook(look(null, { logo: true }))).toEqual({ layoutCode: null, options: {} });
    expect(readLook(look("BASIC"))).toEqual({ layoutCode: "BASIC", options: {} });
  });
  test("a value that is not a look is null: a rename, nothing, the wrong type", () => {
    for (const v of [{ name: "New name" }, null, undefined, "BASIC", ["BASIC"], { layoutCode: 3 }]) expect(readLook(v)).toBeNull();
  });
});

test.describe("sameLook", () => {
  test("a switch left unset reads as off", () => {
    expect(
      sameLook({ layoutCode: "BASIC", options: { logo: true } }, { layoutCode: "BASIC", options: { logo: true, eachCa: false } }),
    ).toBe(true);
    expect(sameLook({ layoutCode: "BASIC", options: { logo: true } }, { layoutCode: "BASIC", options: { logo: true, eachCa: true } })).toBe(
      false,
    );
    expect(sameLook({ layoutCode: "BASIC", options: {} }, { layoutCode: "JUNIOR", options: {} })).toBe(false);
  });
});

test.describe("earlierLooks", () => {
  const current: Look = { layoutCode: "SENIOR", options: { logo: true, eachCa: true } };

  test("newest first, each look once, never the present one", () => {
    const rows = [
      row("2026-12-10T10:00:00Z", look("SENIOR", { logo: true }), look("SENIOR", { logo: true, eachCa: true }), "Bola"),
      row("2026-12-09T10:00:00Z", look("BASIC", { logo: true }), look("SENIOR", { logo: true })),
      row("2026-12-08T10:00:00Z", look("SENIOR", { logo: true }), look("BASIC", { logo: true })), // the same look as the first row's
      row("2026-12-07T10:00:00Z", look("SENIOR", { logo: true, eachCa: true }), look("SENIOR", { logo: true })), // the present look
    ];
    const out = earlierLooks(current, rows);
    expect(out.map((o) => [o.look.layoutCode, o.by, o.replacedAt])).toEqual([
      ["SENIOR", "Bola", "2026-12-10T10:00:00.000Z"],
      ["BASIC", "Ada", "2026-12-09T10:00:00.000Z"],
    ]);
  });

  test("rows that are not look changes are skipped", () => {
    const rows = [
      row("2026-12-10T10:00:00Z", { name: "Old" }, { name: "New" }),
      row("2026-12-09T10:00:00Z", look("BASIC", {}), { name: "x" }),
      row("2026-12-08T10:00:00Z", look("BASIC", {}), look("SENIOR", {})),
    ];
    expect(earlierLooks(current, rows)).toHaveLength(1);
  });

  test("a limit", () => {
    const rows = ["BASIC", "JUNIOR", "PRESCHOOL"].map((c, i) => row(`2026-12-0${i + 1}T10:00:00Z`, look(c, {}), look("SENIOR", {})));
    expect(earlierLooks(current, rows, 2)).toHaveLength(2);
  });
});

test.describe("lookWords", () => {
  const name = (c: string) => ({ BASIC: "Basic card" })[c] ?? c;
  test("the card and the switches that are on", () => {
    expect(lookWords({ layoutCode: "BASIC", options: { logo: true, eachCa: true, classArm: false } }, name)).toBe(
      "Basic card, with school logo, each CA",
    );
    expect(lookWords({ layoutCode: "BASIC", options: {} }, name)).toBe("Basic card, with no switches on");
    expect(lookWords({ layoutCode: null, options: {} }, name)).toBe("The branch's standard layout");
  });
});
