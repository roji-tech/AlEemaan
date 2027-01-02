import type { SchoolProfile } from "./types";

// AlEemaan (Aleeman School, Ibadan): the first school this code was written for, and the one a build is for when NEXT_PUBLIC_SCHOOL is not set.
//
// The words of the sign-in pages are the design artifact's ("Octalve Edu & AlEemaan — UI Design").

export const aleemaan: SchoolProfile = {
  id: "aleemaan",
  brand: {
    name: "AlEemaan",
    tagline: "Secondary & Primary • English & Arabic",
    description: "AlEemaan school management.",
    login: {
      headline: "One school, multiple branches, one login.",
      blurb: "Secondary & Primary, English & Arabic — every branch's records in one place.",
      points: ["Secondary & Primary, English & Arabic", "Branch-level academic terms", "One admin account, every branch"],
    },
    /// The words of the landing page a signed-out visitor sees at `/product` (tasks 0048, 0049 and 0080). This product is one school's own, so the page is about the school and says only what the
    /// repository can vouch for (docs/tasks/0049-landing-about-the-school.md, section 3a lists each claim and where it comes from). There is no `howRun`: how it is installed is not the visitor's business.
    landing: {
      title: "AlEemaan School, Ibadan",
      description: "AlEemaan School in Ibadan, Nigeria, has four branches: secondary and primary, in English and in Arabic.",
      eyebrow: "Ibadan, Nigeria",
      headline: "Secondary and primary education, in English and in Arabic.",
      lead: "AlEemaan School has four branches. Parents and pupils sign in here to follow results, fees and attendance, and staff sign in to do their work.",
      coversHeading: "Our branches",
      covers: [
        { title: "Secondary (English)", text: "The secondary branch, in English." },
        { title: "Primary (English)", text: "The primary branch, in English." },
        { title: "Secondary (Arabic)", text: "The secondary branch, in Arabic." },
        { title: "Primary (Arabic)", text: "The primary branch, in Arabic." },
      ],
      peopleHeading: "For families and staff",
      people: [
        {
          who: "Parents and guardians",
          text: "Read your children's results, see their fees and payments, and follow their attendance in the portal.",
        },
        { who: "Pupils", text: "Read published results and learning materials in the portal." },
        { who: "Teachers", text: "Take the roll and enter marks for your own classes." },
        { who: "Branch administrators and the school's head", text: "Run a branch, or see every branch from one account." },
      ],
      /// The school's own sections (task 0070): what it teaches, what it stands for, and how to ask about a place. The words are adapted from the school's old static page (docs/tasks/0070-landing-programs-admissions-contact.md, section 3a lists each claim);
      /// the motto and the ways to reach the school are NOT here: they are the school profile in Settings.
      about: {
        programsHeading: "Our programs",
        programs: [
          {
            title: "Science",
            text: "Physics, Chemistry, Biology, Mathematics and Computer Science, with practical laboratory work and preparation for the WAEC and NECO examinations.",
          },
          {
            title: "Science with Arabic and Islamic studies",
            text: "Scientific education and Islamic studies taught together, so that pupils are ready for both.",
          },
          {
            title: "Arabic and Islamic studies",
            text: "The Qur'an and Hadith, the Arabic language and Islamic jurisprudence, taught by Islamic scholars, with Qur'an memorisation.",
          },
        ],
        valuesHeading: "What we stand for",
        values: [
          { title: "Academic excellence", text: "A balanced curriculum in science and in Arabic, taught with care." },
          {
            title: "Islamic character",
            text: "Qur'an and Hadith studies, and a school culture rooted in respect, honesty and compassion.",
          },
          { title: "Discipline and values", text: "Self-discipline, punctuality and strong moral values." },
          {
            title: "The whole child",
            text: "Sports, debates, community service and the creative arts help every child discover their potential.",
          },
        ],
        contactHeading: "Admissions and contact",
        contactText: "To ask about a place for your child, contact the school office.",
        contactLabels: { phone: "Telephone", email: "Email", address: "Address", website: "Website" },
      },
      closingHeading: "Part of the AlEemaan community?",
      closingText: "Staff sign in to open their dashboard. Parents and pupils use the portal.",
      /// The public pages worth a link besides sign-in (a path on this site): the first is the hero's quiet button, and every one is in the footer. There is no sign-up page, so there is no sign-up link.
      links: [{ label: "Parent and pupil portal", href: "/portal" }],
    },
  },
  initials: "AE",
  publicName: "Aleeman School",
  printName: "Al-Eemaan",
  defaultName: "Al-Eemaan Schools",
  setup: {
    // The four legacy sections, unified into one school (PRD §3).
    branches: [
      { name: "General Primary", code: "GENPRI" },
      { name: "General Secondary", code: "GENSEC" },
      { name: "Arabiyyah Primary", code: "ARBPRI" },
      { name: "Arabiyyah Secondary", code: "ARBSEC" },
    ],
    sentence: "the school's four branches — Secondary and Primary, English and Arabic —",
  },
  logo: { src: "/school-site/aleeman-logo.png", width: 606, height: 412 },
  referencePrefix: "alm",
  programExample: "Daarul-Hadeeth",
  reportCard: {
    cards: ["PRESCHOOL", "BASIC", "JUNIOR", "SENIOR", "ARABIC_PRIMARY", "ARABIC_JUNIOR", "ARABIC_SENIOR"],
    header: {
      primary: "Al-Eeman Nursery and Primary School",
      secondary: "Al-Eeman School of Science and Arabic Studies",
      address: "Kamjat Bus-Stop, Opeyemi Street, Off Gbagi Market, New Ife Road, Ibadan.",
      motto: "Second to none",
    },
    // Spelled either way ("Eeman" or "Eemaan"), with a dash, a space or nothing after "Al".
    bigWord: { pattern: /^\s*(al[-\s]?e+maa?n)\b[\s.,-]*/i, fallback: "Al-Eeman" },
    arabicSheet: {
      en: { name: "Al-Eeman", rest: "School of Science and Arabic Studies" },
      ar: { name: "مدرسة الإيمان", rest: "للعلوم والدراسات العربية" },
    },
  },
  messages: { emailFrom: "Al-Eemaan School <notifications@aleemaan.sch.ng>", smsSender: "ALEEMAAN" },
  website: true,
  arabicFrontPage: true,
};
