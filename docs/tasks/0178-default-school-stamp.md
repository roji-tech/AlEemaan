# Task 0178: The school's own stamp is the default on report cards (requested 2026-12-10)

The stamp the school sent had to be uploaded by hand on every branch before a card carried one, so cards were printed without it.

## What it does

- A branch with **no stamp of its own** prints the school's stamp. A branch that **uploads one** prints its own instead; **removing** it brings the default back.
- The existing switches still rule: stamp off (or signatures off) prints no stamp.
- A card is still signed and stamped only when it can be (task 0165): not a preview, every result of the pupil's term Published or Locked, the current session. A card with an Approved subject carries neither.

## Decisions

- The image is the cleaned and recoloured version of the stamp that was supplied (background removed, one ink colour), reduced to a 256-colour PNG of about 25 KB and kept in the code as a data URI (`src/lib/signatures/default-stamp.ts`), so it needs no file storage, no seeding and no migration, and every existing branch gets it at once.
- A branch that had already uploaded a stamp keeps it. To use the new default there, remove the uploaded one (Settings > signatures).
- No new route and no new permission.

## Verification

- [x] unit: `tests/unit/signatures.spec.ts` (the default is a transparent PNG of the expected size).
- [x] API: `tests/api/report-signatures.spec.ts` (default when none uploaded, own upload wins, removal restores it, switches remove it).

Run 2026-12-10: unit lane and report signature API tests passed.
