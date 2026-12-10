# TASK-0170: The stamp photograph is cleaned and trimmed properly

- **Requested:** 2026-12-09, by the maintainer: "we also need to place the stamp on the stamp (the card). I have tried to remove the background, but you can retry in case yours might be better, and try to trim if possible", with a phone photograph of the principal's stamp on paper (blue ring stamp, black signature, a brown desk visible along the right and bottom edges).
- **Status:** Built, in a pull request into `dev`.
- **Release:** no database change. Images already uploaded are not touched; upload the stamp again to get the cleaned one.

## What was wrong

The upload in Settings (task [0146](0146-report-card-signatures.md)) already makes the paper transparent and trims the empty margin. Run on the maintainer's photograph it did neither well:

- **The desk was kept as ink.** The brown desk along two edges is darker than the paper, so it counted as part of the stamp: nothing was trimmed (the result was the whole photograph, 338 x 600) and a dark strip stayed on the card.
- **One shade for the whole photograph.** Paper is rarely lit evenly; a darker side came out as a grey haze.
- **A grey fringe** around the blue ink (the soft edges still carried the paper's colour).
- **Detail was lost before the stamp was found.** The whole photograph was shrunk to 600 px first, so a stamp that fills a third of the photograph ended about 175 px wide.

## What it does now (`src/lib/signatures/image.ts`)

1. **The paper's shade is judged where the paper is**: the picture is cut into blocks and each block's shade is the level only a sixth of its pixels are brighter than, blended between blocks. It never strays more than 40 steps from the overall shade, so a block full of ink does not turn into "paper".
2. **What lies beyond the paper is dropped.** Each connected group of marks is judged as a whole. A group that reaches the picture's border *and* has broad parts (a 13 px square, scaled with the picture, wholly dark) is a desk or table edge, not ink: a stamp and a signature are lines, which are never broad. Specks of dust are dropped too. A stamp that fills the picture to its edges is kept (its ring is thin).
3. **The paper's colour is taken back out of the soft edges** of the ink, so a blue stamp is blue and a signature is black, with no grey fringe, on any card colour.
4. **Found at twice the stored size, then shrunk.** The ink is found at 1200 px (square) / 1800 x 900 (wide), trimmed, and only then reduced to the stored 600 px / 900 x 450 (never enlarged). Same limits as before: 4 MB in, 40 megapixels, the same refusals and messages.

On the maintainer's photograph: 338 x 600 with a desk strip before; 339 x 340, the stamp only, after.

## Decisions

- **Fix the upload, not just this one picture.** Anyone who photographs a stamp on a desk hits the same problem; the cleaned file for the maintainer comes out of the same code, so what they see is what an upload gives.
- **No migration, no new setting.** The stored image is still a trimmed PNG with no metadata.
- **Cost:** about one second for a phone photograph (a working size of at most 1.4 million pixels, linear passes only). An upload is rare.
- **Known limit:** a photograph where the paper is darker than 140 of 255 is still refused as too dark; a stamp drawn as a solid filled disc that touches the picture's edge would be taken for a desk.

## Verification

- [x] unit (`tests/unit/signatures.spec.ts`): desk along two edges is left out and the stamp trimmed; paper lit from one side; dust does not widen the trim; a stamp filling the picture is kept; a big photograph is trimmed at full detail. The four new tests **fail on the old code and pass on the new**; the three earlier ones still pass.
- [x] eslint, prettier
- [ ] the maintainer uploads the stamp in Settings > Report signatures and looks at a published card
