# 0137: the school's Arabic report sheets (primary, junior secondary, senior secondary)

- **Status:** Built; see Tests. ONE data-only migration (`20261202090000_arabic_report_sheets`, three school-wide templates).

The maintainer (2026-12-02) sent photos of the three printed Arabic report sheets: "create this template, the 3 templates are almost the same so study them well, it's possible to use one template for the 3 but study them first", and "they'll be under superadmin".

## What the three sheets share (one drawing)
- Letterhead: AL-EEMAN / SCHOOL OF SCIENCE AND ARABIC STUDIES (English, left), bismillah and the school logo (middle), مدرسة الإيمان للعلوم والدراسات العربية (Arabic, right); "EXAMINATION OFFICE / REPORT SHEET" and إدارة الامتحانات / كشف الدرجات; student number, name, session, class in both languages.
- One table, read right to left: number, subject (English and Arabic), marks, grade, remark. After the subjects: attendance, grand total, percentage.
- Footer: overall grade, and signatures of the principal (توقيع الوكيل), exam director and proprietor (توقيع المدير).

## What differs
- The level line: PRIMARY / JUNIOR SECONDARY / SENIOR SECONDARY (المرحلة الابتدائية / الإعدادية / الثانوية).
- The subjects (17, 14, 18), and some Arabic names differ BY LEVEL: "Theology" is التوحيد on primary and junior but العقيدة on senior; "Reading" is القراءة on primary but المطالعة on junior; "Literature" is النصوص والأدب on junior but الأدب on senior.

## Decisions
1. **One drawing** (`ArabicReportSheet`) used by three layout codes `ARABIC_PRIMARY`, `ARABIC_JUNIOR`, `ARABIC_SENIOR` that only change the level line and the Arabic names. Three codes, not one, because a class has to say which sheet it prints and the level cannot be guessed from a class name.
2. **Three school-wide templates** (superadmin: Results > School templates), made by a data-only migration. They change the LOOK only: marks scheme, grade scale and trait groups are empty, so each branch keeps its own. Nothing is added to a branch until the superadmin uses "Add to branches"; the classes are then placed in the template.
3. **Subjects are data**: the sheet lists the pupil's published results in the class's subject order, as the other cards do. The Arabic name beside each comes from a per-level list read off the sheets, matched on the subject's English name however it is punctuated ("Qur'an", "Quran"; "Prin.", "Princ.", "Principles"), or on its Arabic name when the subject is named in Arabic. A subject not on the sheet shows its own name with an empty Arabic cell.
4. The letterhead's two school names are fixed (the paper's wording); address and phone come from the school settings. The e-mail line is left out (the paper prints a web domain, not an e-mail address).
5. Attendance row: times present / times opened. Grand total: marks scored / marks obtainable. Percentage: the card's average, as every other card computes it. Overall grade: the scale band that average falls in.
6. The paper's printing mistakes are NOT copied: "GAND TOTAL", "SECONDARY SECONDARY", and the junior sheet's swapped Arabic for Grand total and Percentage.

## Not done
- No editable Arabic name per subject (a subject spelled very differently gets no Arabic name).
- Subjects without a result are not listed as blank rows.
- The "download report card" HTML file still uses the standard drawing (it does for the other four cards too).

## How to use it (superadmin)
1. Run the migration. Results > School templates then lists "Arabic report sheet: Primary / Junior secondary / Senior secondary".
2. "Add to branches" on each, choosing the Arabic branches.
3. In each branch, Results > Templates: put the classes in the matching template.
4. Name each subject as on the sheet (or in Arabic) so its other name prints beside it, and set the subject order of each class to the sheet's numbering.

## Tests
`tests/unit/arabic-sheet.spec.ts` (list sizes, per-level names, punctuation and Arabic matching, overall grade, the migration's definitions), `tests/api/arabic-report-sheets.spec.ts` (the migration's statement run twice makes three masters; a superadmin adds one to a branch, which keeps its own scheme and scale), `tests/e2e/arabic-report-sheet.spec.ts` (desktop and phone, axe: bilingual rows, right-to-left order, nothing cut off sideways, one A4 page in print).

