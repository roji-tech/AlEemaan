// The school's three printed Arabic report sheets (task 0137), CLIENT-SAFE: the level each layout code prints and the Arabic name beside each subject, read off the paper sheets. Plain data and
// two lookups. The SUBJECTS themselves are never listed from here: the sheet prints the pupil's published results; this only says what the paper writes next to a subject of a given name.
//
// The same English word is printed differently by level ("Theology" is التوحيد on primary and junior, العقيدة on senior; "Reading" is القراءة on primary, المطالعة on junior), so each level has
// its own list. The paper's slips are not copied (the junior sheet swaps the Arabic of "Grand total" and "Percentage").

import { armLabel } from "@/lib/academics/class-label";

export const ARABIC_LAYOUTS = ["ARABIC_PRIMARY", "ARABIC_JUNIOR", "ARABIC_SENIOR"] as const;
export type ArabicLayout = (typeof ARABIC_LAYOUTS)[number];
export const isArabicSheet = (code: string | undefined | null): code is ArabicLayout =>
  !!code && (ARABIC_LAYOUTS as readonly string[]).includes(code);

export const LEVEL_LINE: Record<ArabicLayout, { en: string; ar: string }> = {
  ARABIC_PRIMARY: { en: "Primary school level", ar: "المرحلة الابتدائية" },
  ARABIC_JUNIOR: { en: "Junior secondary school level", ar: "المرحلة الإعدادية" },
  ARABIC_SENIOR: { en: "Senior secondary school level", ar: "المرحلة الثانوية" },
};

/// The rows printed after the subjects, and the other fixed words of the sheet.
export const ROW_ATTENDANCE = { en: "Attendance", ar: "المواظبة" };
export const ROW_GRAND_TOTAL = { en: "Grand total", ar: "المجموع الكلي" };
export const ROW_PERCENTAGE = { en: "Percentage", ar: "النسبة المئوية" };

type Entry = readonly [english: string, arabic: string, ...otherEnglish: string[]];

export const SHEET_SUBJECTS: Record<ArabicLayout, readonly Entry[]> = {
  ARABIC_PRIMARY: [
    ["Qur'an Reading", "القرآن الكريم"],
    ["Theology", "التوحيد"],
    ["Spelling", "التهجية"],
    ["Arabic Vocabularies", "المفردات", "Arabic Vocabulary"],
    ["Arabic", "العربية"],
    ["Islamic Law", "العلوم الشرعية"],
    ["Rhymes", "المحفوظات"],
    ["Hadith", "الحديث"],
    ["Grammar", "النحو", "Arabic Grammar"],
    ["Prophetic History", "السيرة"],
    ["Arabic Expression", "التعبير"],
    ["Reading", "القراءة", "Arabic Reading"],
    ["Etymology", "الصرف"],
    ["Dictation", "قواعد الإملاء"],
    ["Arabic Conversation", "المحادثة"],
    ["Arabic Writing", "الخط"],
    ["Jurisprudence", "الفقه"],
  ],
  ARABIC_JUNIOR: [
    ["Qur'an Reading", "القرآن الكريم"],
    ["Theology", "التوحيد"],
    ["Arabic", "العربية"],
    ["Jurisprudence", "الفقه"],
    ["Qur'an Intonation", "التجويد", "Tajweed"],
    ["Qur'an Exegesis", "التفسير", "Tafsir"],
    ["Principles of Dictation", "قواعد الإملاء", "Dictation"],
    ["Grammar", "النحو", "Arabic Grammar"],
    ["Etymology", "الصرف"],
    ["Hadith", "الحديث"],
    ["Composition", "الإنشاء"],
    ["History", "التاريخ"],
    ["Reading", "المطالعة"],
    ["Literature", "النصوص والأدب"],
  ],
  ARABIC_SENIOR: [
    ["Qur'an Reading", "القرآن الكريم"],
    ["Qur'an Exegesis", "التفسير", "Tafsir"],
    ["Principles of Qur'an", "علوم القرآن", "Qur'anic Sciences"],
    ["Theology", "العقيدة"],
    ["Hadith", "الحديث"],
    ["Principles of Hadith", "مصطلح الحديث"],
    ["Jurisprudence", "الفقه"],
    ["Principles of Jurisprudence", "أصول الفقه"],
    ["Principles of Exegesis", "أصول التفسير"],
    ["Doctrines and Sects", "المذاهب والفرق"],
    ["Grammar", "النحو", "Arabic Grammar"],
    ["Etymology", "الصرف"],
    ["Composition", "الإنشاء"],
    ["Literature", "الأدب"],
    ["Elocution", "البلاغة"],
    ["Law of Inheritance", "الفرائض", "Inheritance"],
    ["History", "التاريخ"],
    ["Prosody", "العروض"],
  ],
};

/// An English subject name as compared: case, apostrophes and punctuation ignored, "&" is "and", "Prin." / "Princ." / "Principle" are "principles", "Qur'an" is "quran".
export function englishKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’‘`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\b(prin|princ|principle)\b/g, "principles")
    .replace(/\bqur an\b/g, "quran");
}

/// An Arabic subject name as compared: vowel marks and the lengthening stroke dropped, the forms of alef made one, final ى as ي and ة as ه.
export function arabicKey(name: string): string {
  return name
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

const HAS_ARABIC = /[\u0600-\u06ff]/;

/// The paper's own entry for a subject of this English name on a level, if it has one.
function paperEntry(layout: ArabicLayout, name: string): Entry | undefined {
  const list = SHEET_SUBJECTS[layout];
  const key = englishKey(name);
  // The sheet's own wording first, so "Dictation" on the junior sheet does not take another subject's alias.
  return list.find(([en]) => englishKey(en) === key) ?? list.find(([, , ...others]) => others.some((o) => englishKey(o) === key));
}

/// The Arabic of the sheet's classes: the class's, then the arm's (its Arabic name, else its own) when the card shows arms. "" when the class has no Arabic name.
export function classArabic(cls: { arabicText?: string | null; armArabicText?: string | null; arm: string }, withArm: boolean): string {
  if (!cls.arabicText) return "";
  return [cls.arabicText, withArm ? (cls.armArabicText ?? armLabel(cls.arm)) : ""].filter((part) => part !== "").join(" ");
}

/// The two names to print for a subject on a level's sheet. The school's own name is kept on its side; the other side is what the school stored for the subject (task 0138), else the paper's,
/// or empty when there is neither. Where the stored text is one of the paper's wordings for that subject on ANY level, this level's own wording is printed (Theology, Reading and Literature
/// are worded differently by level, and one stored value covers all of a school's levels).
export function sheetNames(layout: ArabicLayout, name: string, stored?: string | null): { english: string; arabic: string } {
  const own = name.trim();
  const written = stored?.trim() ?? "";
  if (HAS_ARABIC.test(own)) {
    const key = arabicKey(own);
    return { english: SHEET_SUBJECTS[layout].find(([, ar]) => arabicKey(ar) === key)?.[0] ?? "", arabic: written || own };
  }
  const paper = paperEntry(layout, own)?.[1] ?? "";
  if (!written) return { english: own, arabic: paper };
  const isPapers = ARABIC_LAYOUTS.some((level) => {
    const word = paperEntry(level, own)?.[1];
    return word !== undefined && arabicKey(word) === arabicKey(written);
  });
  return { english: own, arabic: isPapers && paper ? paper : written };
}

/// The scale band an average falls in: the highest band whose lower bound it reaches.
export function bandFor<T extends { min: number }>(average: number | null, legend: readonly T[]): T | null {
  if (average === null) return null;
  return [...legend].sort((a, b) => b.min - a.min).find((band) => average >= band.min) ?? null;
}
