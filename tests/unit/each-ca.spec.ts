import { test, expect } from "@playwright/test";
import { COMPACT_FROM, caColumns, columnSum, columnsToShow, partFor } from "../../src/lib/results/each-ca";
import { LAYOUT_OPTION_KEYS, mergeLayoutOptions } from "../../src/lib/results/templates-rules";
import { generateReportCardHtml } from "../../src/lib/academics/report-card-export";
import { sampleCard } from "../../src/lib/results/template-preview-rules";

// Task 0183: "Show each CA". Which columns a card draws, what each subject puts in them, and that the option is off unless it says exactly true.

const part = (name: string, max: number, score: number) => ({ name, max, score });
const maths = { parts: [part("CA 1", 10, 8), part("CA 2", 10, 7.5), part("Project", 20, 15)] };
const english = { parts: [part("ca 1", 10, 6), part(" CA  2 ", 10, 9), part("Project", 15, 10)] };

test.describe("the columns", () => {
  test("names in order of first appearance, matched ignoring case and extra spaces; the maximum only when every subject agrees", () => {
    expect(caColumns([maths, english])).toEqual([
      { name: "CA 1", max: 10 },
      { name: "CA 2", max: 10 },
      { name: "Project", max: null }, // 20 in one subject, 15 in the other
    ]);
  });

  test("a card without parts has no columns, so the single CA column is drawn", () => {
    expect(caColumns([])).toEqual([]);
    expect(caColumns([{}, { parts: [] }])).toEqual([]);
  });

  test("a blank part name is never a column", () => {
    expect(caColumns([{ parts: [part("   ", 10, 1), part("CA", 10, 2)] }])).toEqual([{ name: "CA", max: 10 }]);
  });

  test("shown only when the option is exactly true: silence, false and look-alikes hide it", () => {
    expect(columnsToShow({ eachCa: true }, [maths])).toHaveLength(3);
    for (const options of [undefined, {}, { eachCa: false }, { eachCa: "yes" }, { eachCa: 1 }])
      expect(columnsToShow(options, [maths])).toEqual([]);
  });

  test("a subject without a part shows nothing for it, and sums skip it", () => {
    const columns = caColumns([maths, english]);
    const science = { parts: [part("CA 1", 10, 4)] };
    expect(partFor(science, columns[1])).toBeNull();
    expect(partFor(english, columns[1])?.score).toBe(9);
    expect(columnSum([maths, english, science], columns[0])).toBe(18);
    expect(columnSum([science], columns[1])).toBeNull();
  });

  test("sums are exact to two places", () => {
    const c = { name: "CA", max: 10 };
    expect(columnSum([{ parts: [part("CA", 10, 0.1)] }, { parts: [part("CA", 10, 0.2)] }], c)).toBe(0.3);
  });

  test("the compact size starts at five columns", () => {
    expect(COMPACT_FROM).toBe(5);
  });
});

test.describe("the option", () => {
  test("is a layout option a template may set, merged like the others, and unset in a layout that says nothing", () => {
    expect(LAYOUT_OPTION_KEYS).toContain("eachCa");
    expect(mergeLayoutOptions({ logo: true }, { eachCa: true }).eachCa).toBe(true);
    expect(mergeLayoutOptions({ logo: true, eachCa: true }, { eachCa: false }).eachCa).toBe(false);
    expect(mergeLayoutOptions({ logo: true }, null).eachCa).toBeUndefined();
    expect(mergeLayoutOptions({ logo: true }, { eachCa: "yes" }).eachCa).toBeUndefined();
  });
});

test.describe("the sample and the downloaded file", () => {
  const base = {
    school: { name: "School", principal: null, motto: null, address: null, phone: null },
    branch: { id: "b", name: "Branch" },
    classOf: null,
    period: { id: "p", label: "1st Term", session: "2026/2027" },
    subjects: [{ id: "m", name: "Mathematics" }],
    totalMax: 100,
    traits: [],
    legend: [],
    layout: { code: "BASIC", name: "Basic", options: { eachCa: true } },
  };

  test("a sample card carries the scheme's CAs, all empty, so the preview shows the headings", () => {
    const c = sampleCard({
      ...base,
      caParts: [
        { name: "CA 1", max: 20 },
        { name: "CA 2", max: 20 },
      ],
    });
    expect(caColumns(c.subjects)).toEqual([
      { name: "CA 1", max: 20 },
      { name: "CA 2", max: 20 },
    ]);
    expect(c.subjects[0].parts!.every((p) => p.score === 0)).toBe(true);
    expect(sampleCard(base).subjects[0].parts).toBeUndefined();
  });

  test("the downloaded file draws one column per CA when asked, and the single CA Score column when not", () => {
    const card = sampleCard({
      ...base,
      caParts: [
        { name: "CA 1", max: 20 },
        { name: "<b>CA 2</b>", max: 20 },
      ],
    });
    const each = generateReportCardHtml(card, "https://example.test");
    expect(each).toContain('<th style="text-align: right;">CA 1 (20)</th>');
    expect(each).toContain("&lt;b&gt;CA 2&lt;/b&gt; (20)"); // a name is never written as markup
    expect(each).not.toContain("CA Score");
    const plain = generateReportCardHtml({ ...card, layout: { ...card.layout!, options: {} } }, "https://example.test");
    expect(plain).toContain("CA Score");
    expect(plain).not.toContain("CA 1 (20)");
  });
});
