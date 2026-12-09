# TASK-0146: Signature and stamp images on report cards

- **Requested:** 2026-12-03, by the maintainer: upload the signatures and the stamp as images, the class teacher's signature included, with their sizes adjustable in Settings.
- **Status:** Completed

## 1. What

| Image | Who uploads or replaces | Who may remove | Where it prints |
| --- | --- | --- | --- |
| Principal's signature | an administrator of the school (a superadmin: any) | the same | the principal's signature box |
| School stamp | the same | the same | beside the principal's signature |
| Class teacher's signature | **only that member of staff**, for their own record | them, or an administrator of the school | the class teacher's box, on the cards of their class |

All optional. With nothing uploaded a card prints exactly as before: a line to sign on.

Settings, per school: a switch (on by default) and one size for each of the three images (nine steps, default the fourth). Shown on Settings > Report signatures (superadmin) and on Results > Templates (an administrator of the school).

## 2. When a card is signed

A signature on a card says the school stands behind it, so the images appear only when **all** of these hold:

1. it is not a preview, and the pupil has at least one published result for the term and **none** still unpublished;
2. the term belongs to the school's **current session** (an old card must not carry the signature of someone who was not there; it keeps the lines);
3. the school's switch is on, and the card's layout has signature lines.

The class teacher's signature is that of the class teacher of the arm on the card, and only if that arm has one now.

## 3. How

- **Storage:** a new table `ReportSignature` (one additive migration). `slot` is unique: `PRINCIPAL:<branch>`, `STAMP:<branch>` or `TEACHER:<staff record>`. Files go to the private image store (the one photographs use).
- **The image:** JPEG, PNG or WebP up to 4 MB, judged by its bytes, decoded and drawn again as a PNG with no metadata. White paper becomes transparent (judged against the paper's own shade, so a phone photo of a signature works), and the empty margin is trimmed. (Improved in [0170](0170-stamp-cleanup.md): the shade is judged where the paper is, a desk beyond the paper is left out, dust is dropped.) A picture with no ink, or mostly dark, is refused with advice.
- **Delivery:** the images travel **inside the card** as `data:` addresses. So they are covered by the card's own access check (staff, family portal), print without waiting for a second request, and are in the downloaded card. No new public or image address.
- **Sizes:** fixed CSS classes per step (the content-security policy allows no inline styles).
- **Where drawn:** the standard card, the four printed school cards, the Arabic sheet (principal's signature and stamp only: its other two lines are other offices) and the downloaded file.
- **Audit:** every upload, removal and setting change.

## 4. Not done

- A snapshot of the signature at the moment of publication. Replacing a signature changes how the current session's published cards print.

## 5. Verification

- [x] tsc, eslint, prettier, build, unit tests
- [x] unit: the image treatment
- [x] API: who may upload and remove; when a card carries the images; the family portal
- [x] browser: upload in settings, change a size, see it on the card; accessibility scan; phone width

Run 2026-12-03: tsc, eslint, build; unit, related API and browser specs (desktop and phone): 2031 passed, 11 skipped by design, 1 failed on a mistake in the test, corrected and re-run (5 passed). The whole browser suite was not run.

Worth knowing: a card is signed once it has published results and none waiting. A subject with no marks entered at all does not hold the signatures back.
