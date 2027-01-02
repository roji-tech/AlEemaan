import type { SchoolProfile } from "./types";

// AlIhsan (Ihsan Nursery and Primary School, Ondo; task 0196). The name, the town and the two levels are from the school's own admission form; nothing else about the school is known yet, so nothing
// else is said: no logo, no website, no motto, no telephone, no sender address. Each is left empty here (and the screens and papers then leave it out), never filled with another school's.

export const alihsan: SchoolProfile = {
  id: "alihsan",
  brand: {
    name: "AlIhsan",
    tagline: "Nursery & Primary • Ondo",
    description: "AlIhsan school management.",
    login: {
      headline: "One school, one login.",
      blurb: "Nursery and primary, with every class's records in one place.",
      points: ["Results and report cards", "Fees and payments", "Attendance"],
    },
    landing: {
      title: "AlIhsan Nursery and Primary School, Ondo",
      description: "Ihsan Nursery and Primary School, Ondo: where parents, pupils and staff sign in.",
      eyebrow: "Ondo, Nigeria",
      headline: "Nursery and primary education in Ondo.",
      lead: "Parents and pupils sign in here to follow results, fees and attendance, and staff sign in to do their work.",
      coversHeading: "What families can follow",
      covers: [
        { icon: "results", title: "Results", text: "Read the results the school has published, term by term." },
        { icon: "fees", title: "Fees", text: "See what is owed and what has been paid." },
        { icon: "attendance", title: "Attendance", text: "See the days your child was in school." },
      ],
      peopleHeading: "For families and staff",
      people: [
        {
          who: "Parents and guardians",
          text: "Read your children's results, see their fees and payments, and follow their attendance in the portal.",
        },
        { who: "Pupils", text: "Read published results and learning materials in the portal." },
        { who: "Teachers", text: "Take the roll and enter marks for your own classes." },
        { who: "The school's head and administrators", text: "Run the whole school from one account." },
      ],
      about: {
        // What the school teaches and stands for is the school's to say: these two sections are not drawn while their lists are empty.
        programsHeading: "Our programs",
        programs: [],
        valuesHeading: "What we stand for",
        values: [],
        contactHeading: "Admissions and contact",
        contactText: "To ask about a place for your child, contact the school office.",
        contactLabels: { phone: "Telephone", email: "Email", address: "Address", website: "Website" },
      },
      closingHeading: "Part of the AlIhsan community?",
      closingText: "Staff sign in to open their dashboard. Parents and pupils use the portal.",
      links: [{ label: "Parent and pupil portal", href: "/portal" }],
    },
  },
  initials: "IH",
  publicName: "Ihsan Nursery and Primary School",
  printName: "Al-Ihsan",
  defaultName: "Ihsan Nursery and Primary School",
  setup: { branches: [{ name: "Nursery and Primary" }], sentence: "the school's first branch, Nursery and Primary," },
  logo: null,
  referencePrefix: "ihs",
  programExample: "Evening classes",
  reportCard: {
    // A nursery and primary school: no secondary card.
    cards: ["PRESCHOOL", "BASIC", "ARABIC_PRIMARY"],
    header: { primary: "Ihsan Nursery and Primary School", secondary: "Ihsan Nursery and Primary School", address: "Ondo", motto: "" },
    // "Ihsan", "Al-Ihsan", "Al Ihsan" or "AlIhsan".
    bigWord: { pattern: /^\s*((?:al[-\s]?)?ihsaa?n)\b[\s.,-]*/i, fallback: "Ihsan" },
    arabicSheet: {
      en: { name: "Ihsan", rest: "Nursery and Primary School" },
      // The school must confirm how it writes its name in Arabic.
      ar: { name: "مدرسة الإحسان", rest: "" },
    },
  },
  messages: { emailFrom: null, smsSender: "ALIHSAN" },
  website: false,
  arabicFrontPage: false,
};
