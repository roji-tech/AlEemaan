import type { LandingCopy } from "@/components/landing/LandingPage";
import type { SchoolAbout } from "@/components/landing/SchoolInfo";
import type { LayoutCode } from "@/lib/results/templates-rules";

// What one school must say about itself (task 0196). What differs between two schools running this code is a field here, and the compiler names whatever a new school left out. Two pictures are
// kept by school in files of their own: the logo of the app icons (src/lib/brand-icon.ts) and a built-in stamp (src/lib/signatures/default-stamp.ts). The steps for a new school are in
// docs/DEPLOYMENT.md, section 9. What a school can type for itself in the app (its address, telephone, motto, head and so on, in Settings) is not here, except as what a paper prints until it has been typed.

/// The words of the school's front page (`LandingPage`), with the title and description of its tab and the school's own sections. `title` begins with `brand.name`. An empty `about.programs` or
/// `about.values` draws no section; `covers` and `people` need items, because their headings are always drawn. tests/unit/schools.spec.ts holds this and refuses figures and offers in the words.
export type SchoolLanding = LandingCopy & { title: string; description: string; about: SchoolAbout };

export type SchoolProfile = {
  /// The value of NEXT_PUBLIC_SCHOOL that picks this school, and the first word of its cookie names and stored file names. Never change it for a school in use: everybody would be signed out.
  id: string;
  /// The name and the words of the sign-in pages, the e-mails, the installed app and the front page (`src/lib/brand.ts` is how the screens read them). `name` goes without the word School, which the app
  /// adds where it wants it ("AlEemaan School Management").
  brand: {
    name: string;
    /// Shown under the logo on the compact (phone) sign-in header.
    tagline: string;
    description: string;
    login: { headline: string; blurb: string; points: readonly string[] };
    landing: SchoolLanding;
  };
  /// Two letters for the square beside the name in the parent and pupil portal and, until the school has given a logo, for the tab and app icons (src/lib/app-icon.tsx).
  initials: string;
  /// The school's name as its public website and its sign-in page write it.
  publicName: string;
  /// The name as printed papers and messages write it ("Al-Eemaan"), without the word School, which the messages add; the question papers' watermark prints it in capitals.
  printName: string;
  /// What the school is called until somebody names it in Settings.
  defaultName: string;
  /// The branches the first-run set-up page makes, and how its text names them: `sentence` stands between "It creates the administrator account and" and "then disables itself." More branches are added
  /// later on the Branches page.
  setup: { branches: readonly { name: string; code?: string }[]; sentence: string };
  /// The small letters the reference of a school-fee payment begins with ("alm": `alm_pay_…`, `alm_man_…`); a program's payments begin with `prg_` in every school. In capitals they stand in the receipt
  /// number of a program's payment when the first four characters of its branch's name hold no letter A to Z and no figure.
  referencePrefix: string;
  /// A program such as this school might run, shown in grey as the example in the form for a new one.
  programExample: string;
  /// The school's logo in `public/`, on report cards and printed profiles, and in the header of its website if it has one. Null until the school gives one: those papers then print without a picture.
  logo: { src: string; width: number; height: number } | null;
  reportCard: {
    /// The printed cards a new school starts with. The migrations write a school template for every card there is; the set-up page puts those that are not named here in the archive, where a
    /// superadmin can bring one back (Results > School templates).
    cards: readonly LayoutCode[];
    /// What the school's own paper cards print at the top, used for each detail that Settings leaves empty. An empty address or motto prints nothing.
    header: { primary: string; secondary: string; address: string; motto: string };
    /// The word printed large on a nursery or primary card: how to find it at the start of the school's name (the first group, in brackets, is what is printed), and what to print when the name does not
    /// start with it. The `fallback` also names the school in the descriptions of its report card templates.
    bigWord: { pattern: RegExp; fallback: string };
    /// The two-language heading of the Arabic report sheet: the name, then the rest of it. An empty `rest` prints nothing.
    arabicSheet: { en: { name: string; rest: string }; ar: { name: string; rest: string } };
  };
  messages: {
    /// The sender of the e-mails of Communication when EMAIL_FROM is not set. Null: the school has no address of its own yet, and such an e-mail is then a failed send that says so. Invitations, password
    /// resets and the other account e-mails always need EMAIL_FROM.
    emailFrom: string | null;
    /// The SMS sender name when TERMII_SENDER_ID is not set (at most 11 characters, registered with Termii).
    smsSender: string;
  };
  /// Whether this school has the website of `src/app/(marketing)/(site)` (its history, fees, bank accounts, anthem and so on, written for AlEemaan). False: `/` is the front page made from
  /// `brand.landing`, and the website's other pages do not exist.
  website: boolean;
  /// Whether the front page also exists in Arabic at `/ar` (its words are `src/lib/landing-ar.ts`, written for AlEemaan).
  arabicFrontPage: boolean;
};
