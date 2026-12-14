# 0188: A guardian signs in with their phone or e-mail and their access code

Requested by the maintainer, 2026-12-14: "I want guardians to be able to sign in with email/phone plus the code". Builds on 0186.

## What exists already

The parent sign-in takes a child's admission number and a secret: the guardian's access code, or, while the branch allows it, the guardian's phone or e-mail.

## Change

- On the parent sign-in (and the one shared form when portals are off), the first box takes **a phone number, an e-mail address or a child's admission number**. The pupil sign-in is unchanged.
- The admission number is tried first, as before. When that fails and what was typed is a phone or e-mail, the guardians with it are found and **only their access code** is accepted. A phone or e-mail never opens anything by itself here.
- The sign-in reaches the guardian's children, exactly as before: allowed links, the code's term, the branch's sign-in switch, standing. The first child that can be opened is shown first. Where a branch turns "other children" off for guardians, only that child is shown (an admission number chooses another).
- Guardians sharing a phone: each one's code finds its owner (at most five are tried).
- Guessing limits count one phone as one, however it is written (0803… or +234803…). Every failure has the same sentence, and an unknown phone costs the same work as a known one.
- Guardian slips say to sign in with the phone or e-mail.

No schema change.

## Not this task

Sign-in by one-time link or SMS; changing the older phone-only or date-of-birth sign-in (the school's own switch).

## Tests

Unit: what is read as a phone or e-mail. API: phone in two spellings and e-mail with the code; every child; a wrong code; an unknown phone; phone or e-mail as the secret refused; a blocked child left out; two guardians on one phone; an ended code; a closed branch; the pupil door refuses. Browser: the parent signs in with a phone and code.
