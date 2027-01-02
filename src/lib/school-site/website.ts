import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SCHOOL } from "@/schools";

// The pages under `src/app/(marketing)/(site)` are AlEemaan's own website: its history, its fees and bank accounts, its anthem, its telephone numbers. A build for a school that has no website of its own
// (`website: false`, src/schools) must never show them (task 0196), so every one of them asks here first: the page is a 404 and its title is not in the tab either.

/// The first line of every page of the website but `/select-role`, which every school has. At `/` a school with no website shows its start page instead (next.config.ts).
export function websiteOnly(): void {
  if (!SCHOOL.website) notFound();
}

/// A website page's own title and description, for the school whose website it is.
export const websiteMetadata = (metadata: Metadata): Metadata => (SCHOOL.website ? metadata : {});
