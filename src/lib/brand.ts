import { SCHOOL } from "@/schools";

// The brand strings the screens read. What is brand-specific in this repo: this file, app/brand.css (the colours), lib/brand-icon.ts (the logo of the app icons) and src/schools/.
// The shared UI reads its words from here, so the components stay code-identical with Octalve Edu's.
//
// The words themselves belong to the school this build is for: `src/schools/<school>.ts` (task 0196). Change them there.

export const brand = {
  ...SCHOOL.brand,
  /// This product's own word for what the artifact draws as "Branches".
  place: { singular: "branch", plural: "branches", Singular: "Branch", Plural: "Branches" },
} as const;
