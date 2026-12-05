import { test, expect } from "@playwright/test";
import { quoted, usedBy } from "../../src/lib/academics/scheme-usage";

// Task 0158: who relies on a scheme or grade scale. A reference follows newer versions.
test.describe("usedBy", () => {
  const versions = [
    { id: "v1", supersedesId: null },
    { id: "v2", supersedesId: "v1" },
    { id: "v3", supersedesId: "v2" },
    { id: "other", supersedesId: null },
  ];
  const uses = [
    { ref: "v1", name: "Beta" },
    { ref: "v3", name: "Alpha" },
    { ref: "v2", name: "Alpha" },
    { ref: "other", name: "Gamma" },
  ];

  test("the newest version is used by whatever names it or an older one, once each, in order", () => {
    expect(usedBy(versions, uses)("v3")).toEqual(["Alpha", "Beta"]);
    expect(usedBy(versions, uses)("other")).toEqual(["Gamma"]);
  });

  test("a replaced version is used by nothing; an unknown id and an unused scheme too", () => {
    for (const id of ["v1", "v2", "nope"]) expect(usedBy(versions, uses)(id)).toEqual([]);
    expect(usedBy(versions, [])("v3")).toEqual([]);
  });

  test("names read as a sentence", () => {
    expect([quoted([]), quoted(["A"]), quoted(["A", "B"]), quoted(["A", "B", "C"])]).toEqual([
      "",
      '"A"',
      '"A" and "B"',
      '"A", "B" and "C"',
    ]);
  });
});
