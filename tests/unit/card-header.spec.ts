import { test, expect } from "@playwright/test";
import { PAPER_HEADER, cardHeader, splitBrand } from "../../src/lib/results/card-header";
import { DEFAULT_SCHOOL_NAME } from "../../src/lib/settings/school-defaults";

// Task 0173: what the top of a report card says when the school has (or has not) filled in its details.

const none = { address: null, motto: null };

test("a school that has not named itself gets the paper header of the card's level, with the paper address and motto", () => {
  expect(cardHeader({ name: DEFAULT_SCHOOL_NAME, ...none }, true)).toEqual({
    name: PAPER_HEADER.primary,
    address: PAPER_HEADER.address,
    motto: PAPER_HEADER.motto,
  });
  expect(cardHeader({ name: DEFAULT_SCHOOL_NAME, ...none }, false).name).toBe(PAPER_HEADER.secondary);
  // Spaces, capitals and an empty name count as "not named".
  expect(cardHeader({ name: "  al-eemaan   SCHOOLS ", ...none }, true).name).toBe(PAPER_HEADER.primary);
  expect(cardHeader({ name: "   ", ...none }, false).name).toBe(PAPER_HEADER.secondary);
});

test("what the school filled in is what the card prints", () => {
  expect(cardHeader({ name: "Al-Eemaan Junior Academy", address: " 5 High Street ", motto: "Knowledge first" }, true)).toEqual({
    name: "Al-Eemaan Junior Academy",
    address: "5 High Street",
    motto: "Knowledge first",
  });
  // An address that is only spaces is not an address.
  expect(cardHeader({ name: "X School", address: "   ", motto: "" }, false)).toMatchObject({
    address: PAPER_HEADER.address,
    motto: PAPER_HEADER.motto,
  });
});

test("the big word is the school's name either way it is spelled, and the rest is not repeated", () => {
  expect(splitBrand("Al-Eeman Nursery and Primary School")).toEqual({ brand: "AL-EEMAN", rest: "Nursery and Primary School" });
  expect(splitBrand("Al-Eemaan Nursery and Primary School")).toEqual({ brand: "AL-EEMAAN", rest: "Nursery and Primary School" });
  expect(splitBrand("Aleeman, Primary")).toEqual({ brand: "ALEEMAN", rest: "Primary" });
  // A name that does not start with it keeps the whole name under the school's word.
  expect(splitBrand("Hillside Nursery")).toEqual({ brand: "AL-EEMAN", rest: "Hillside Nursery" });
  // The generic name of an unnamed school is never printed twice ("AL-EEMAN" then "AL-EEMAAN SCHOOLS").
  const header = cardHeader({ name: DEFAULT_SCHOOL_NAME, ...none }, true);
  expect(splitBrand(header.name).rest.toLowerCase()).not.toContain("eemaan");
});
