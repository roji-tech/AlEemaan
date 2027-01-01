import { SCHOOL } from "@/schools";

// The school's defaults that the browser may read too (school-settings.ts talks to the database, so a screen cannot import it).

/// What the school-wide row is called until somebody names it (`src/schools/<school>.ts`).
export const DEFAULT_SCHOOL_NAME = SCHOOL.defaultName;
