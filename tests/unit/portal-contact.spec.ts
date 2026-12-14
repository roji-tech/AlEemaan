import { test, expect } from "@playwright/test";
import { contactOf } from "@/lib/portal/contact";

// Task 0188: what a parent may type in place of an admission number.

test("an e-mail address, in any case", () => {
  expect(contactOf("  Mrs.Yusuf@Example.com ")).toEqual({ email: "mrs.yusuf@example.com" });
});

test("one phone, however it is written", () => {
  for (const typed of ["08030001111", "+234 803 000 1111", "234-803-000-1111", "(0803) 000.1111"])
    expect(contactOf(typed), typed).toEqual({ phoneKey: "8030001111" });
});

test("an admission number is neither", () => {
  for (const typed of ["2026/0001", "ADM/COMM/001", "SEV001", "123456", ""]) expect(contactOf(typed), typed).toBeNull();
});
