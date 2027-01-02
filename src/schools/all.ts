import { aleemaan } from "./aleemaan";
import { alihsan } from "./alihsan";
import type { SchoolProfile } from "./types";

// Every school there is. For the build (next.config.ts) and the tests: a screen reads `SCHOOL` from "@/schools", because importing this list sends every school's profile to the browser.

export const SCHOOLS: Readonly<Record<string, SchoolProfile>> = { aleemaan, alihsan };

/// The school a value of `NEXT_PUBLIC_SCHOOL` names. Not set (or empty) is AlEemaan, whose deployments are older than the variable; anything else has to be a school's id, so a mistyped one stops the
/// build instead of quietly making some school's app.
export function schoolFor(value: string | undefined): SchoolProfile {
  const id = value?.trim() || aleemaan.id;
  if (!Object.hasOwn(SCHOOLS, id)) throw new Error(`NEXT_PUBLIC_SCHOOL is "${id}". It must be one of: ${Object.keys(SCHOOLS).join(", ")}.`);
  return SCHOOLS[id];
}
