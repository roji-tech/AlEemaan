import { aleemaan } from "./aleemaan";
import { alihsan } from "./alihsan";
import type { SchoolProfile } from "./types";

export type { SchoolLanding, SchoolProfile } from "./types";

// One codebase, one school per deployment (task 0196, ADR 0016). What differs between schools is in the school's profile, and shared code reads it from here: `SCHOOL.publicName`, never a
// school's name. What a school can type for itself in Settings (address, telephone, motto) stays there. A new school is a file beside this one, a line in `all.ts` and a case below
// (docs/DEPLOYMENT.md, section 9).

/// The school of this build. `NEXT_PUBLIC_SCHOOL` is written into the code when the app is built (next.config.ts, which refuses a name that is not a school), so only the answer of this comparison is
/// left in what the browser downloads: written any other way, every visitor would download every school's profile.
export const SCHOOL: SchoolProfile = process.env.NEXT_PUBLIC_SCHOOL === "alihsan" ? alihsan : aleemaan;
