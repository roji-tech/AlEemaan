# 0016 — One codebase for several schools; one deployment is one school, chosen when it is built

Status: Proposed
Decided by: — (the maintainer asked for this approach on 2026-12-24; accepting the record is theirs)
Recorded: 2026-12-24

## Context

A second school, AlIhsan, is to use the application. The first idea was a copy of the repository with the names changed. The maintainer then asked for one project with a constants file or an environment
variable instead, so that later updates are made once.

The application was written for one school (ADR 0001): no table has a school column, and AlEemaan's name stood in at least 54 places of the shared code, among them the cookie names, the names of stored files and the
headings of the report cards. Its initials in the portal and the stamp printed on its cards came on top.

## Decision

- **One school per deployment.** Each school has its own deployment, database, secrets, file storage and domain. ADR 0001 ("exactly one school") is about
  what a database holds, and stands: there is still no school column anywhere, and branches are not tenants.
- **`NEXT_PUBLIC_SCHOOL` names the school, and it is read when the app is built.** Not set means AlEemaan, whose deployments are older than the variable. An unknown name stops the build, and a server that
  is started for another school than it was built for refuses to start.
- **What differs between schools is one typed file per school**, `src/schools/<school>.ts`. Shared code reads `SCHOOL` and names no school. What a school can type itself (address, telephone, motto, principal)
  stays in Settings; the file holds only the address and motto that the cards print until they are typed. Two pictures are kept by school in files of their own: the logo of the app icons and a built-in stamp.
- **What a school has not given is left out, never borrowed**: no logo, stamp, sender address or web page of another school is used in its place.
- **AlEemaan does not change**: the same cookies, file names, papers and pages, and no migration.

## Alternatives Considered

- **A copy of the repository for each school:** every fix would be made twice, and the copies drift apart. The two repositories kept in step today (this one and Octalve Edu) show what that costs.
- **Several schools in one database (a school column on every table):** one deployment and one migration for all, but every query, unique rule and permission check would have to be changed and proved again,
  and one missed filter would show a school another's children. Octalve Edu is the product built that way.
- **Choosing the school when the server starts, or by the address asked for:** the tab title, icons and the scripts sent to the browser are made at build time, so the page and the server could disagree.

## Consequences

- A fix is written once, and a merge into `prod` releases it to every school at the same moment. So **every school's database has to be migrated before that merge**, and a fault reaches every school too.
- A school that wants something of its own needs a field in the profile or a setting, not a branch of the code. A profile that fills with yes/no switches is a sign that this is going wrong.
- The full test suite runs against AlEemaan's build. Another school's build is held by the unit rules below and by a look at its pages before its release.
- Names no person sees (browser storage keys, one broadcast channel) keep the word `aleemaan` in every build. So do the pictures and recordings of AlEemaan's website under `public/`: no page of another
  school links to them, but their addresses answer. Nothing private may be put in a profile or in `public/`.
- **Revisit if:** there are more than a handful of schools (building and migrating each one becomes the work), or schools need to share people or data.

## Enforced by

`tests/unit/schools.spec.ts`: the choice of school and its refusals; no word left empty in a profile (the compiler names a field that is missing); none of another school's names in it; the website only for
AlEemaan; no school's name in the text of a file under `src`; and AlEemaan's values as they were. The build (an unknown name) and the start-up check (`src/instrumentation-node.ts`) hold the rest.

## Binds

- `src/schools/`
- `next.config.ts`, `src/instrumentation-node.ts`
- `tests/unit/schools.spec.ts`
- `docs/DEPLOYMENT.md`, section 9
