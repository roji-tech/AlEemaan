import "../support/env";
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import ts from "typescript";
import { checkSchoolOfBuild } from "@/instrumentation-node";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { PORTAL_COOKIE_NAME } from "@/lib/portal/auth";
import { PAPER_HEADER } from "@/lib/results/card-header";
import { keepOwnCards, nameSeededMasters } from "@/lib/results/school-seeds";
import { SEED_TEMPLATES } from "@/lib/results/seed-templates";
import { LAYOUT_CODES } from "@/lib/results/templates-rules";
import { DEFAULT_SCHOOL_NAME } from "@/lib/settings/school-defaults";
import { defaultStampOf } from "@/lib/signatures/default-stamp";
import { SCHOOL } from "@/schools";
import { SCHOOLS, schoolFor } from "@/schools/all";

// One codebase, one school per deployment (task 0196). Held here: which school a value of NEXT_PUBLIC_SCHOOL picks and that a mistyped one is refused; that every profile is complete and says nothing of
// another school; and that no school's name is written into the shared code, where it would show on every other school's screens. No server, no database.

const ROOT = process.cwd();
const all = Object.values(SCHOOLS);

/// The words that belong to one school only: its name in every spelling met in this repository, the letters of its payment references where they stand alone, its town, and what is particular to it.
/// A new school needs its words here: they are how these tests know its name.
const MARKS: Record<string, RegExp> = {
  aleemaan: /al[-\s_]?e{1,2}ma{1,2}n|الإيمان|(?<![a-z])alm(?![a-z])|\bibadan\b|إبادان|gbagi|kamjat|sulawal|daarul|second to none/i,
  alihsan: /ihsa{1,2}n|الإحسان|(?<![a-z])ihs(?![a-z])|\bondo\b/i,
};
const marksOf = (id: string): RegExp => MARKS[id] ?? /(?!)/; // none written yet: matches nothing, and "says nothing of another school" says what to add

test.describe("which school a build is for", () => {
  test("not set, empty or blank is AlEemaan, whose deployments are older than the variable; each school's own name picks it", () => {
    for (const value of [undefined, "", "   "]) expect(schoolFor(value).id, JSON.stringify(value)).toBe("aleemaan");
    for (const id of Object.keys(SCHOOLS)) expect(schoolFor(id).id).toBe(id);
    expect(schoolFor(" alihsan ").id).toBe("alihsan");
  });

  test("a name that is not a school is refused, never answered with some school, and the message names the variable and the choices", () => {
    for (const bad of ["alihsann", "AlIhsan", "ihsan", "aleeman", "constructor", "__proto__", "toString", "true", "aleemaan,alihsan"])
      expect(() => schoolFor(bad), bad).toThrow(`NEXT_PUBLIC_SCHOOL is "${bad}". It must be one of: ${Object.keys(SCHOOLS).join(", ")}.`);
  });

  test("every profile in src/schools has its line in the list: without it the build of that school stops", () => {
    const files = fs.readdirSync(path.join(ROOT, "src/schools")).map((f) => f.replace(/\.ts$/, ""));
    expect(files.filter((f) => !["all", "index", "types"].includes(f)).toSorted()).toEqual(Object.keys(SCHOOLS).toSorted());
  });

  test("CI builds every school in the list besides AlEemaan, which its other jobs build: a release reaches them all", () => {
    const ci = fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
    const built = /^ {8}school: \[([^\]]*)\]$/m
      .exec(ci)?.[1]
      .split(",")
      .map((id) => id.trim());
    expect(built?.toSorted()).toEqual(
      Object.keys(SCHOOLS)
        .filter((id) => id !== "aleemaan")
        .toSorted(),
    );
    expect(ci).toContain("NEXT_PUBLIC_SCHOOL: ${{ matrix.school }}");
  });

  test("the line that picks the school of a build picks each school in the list, and AlEemaan when the variable is not set", () => {
    // `SCHOOL` is read once, when its module loads, so the module is compiled here and run once for each value.
    const code = ts.transpileModule(fs.readFileSync(path.join(ROOT, "src/schools/index.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const picked = (value: string | undefined) => {
      const made: { SCHOOL?: { id: string } } = {};
      const load = (name: string) => ({ [path.basename(name)]: SCHOOLS[path.basename(name)] });
      new Function("exports", "require", "process", code)(made, load, { env: { NEXT_PUBLIC_SCHOOL: value } });
      return made.SCHOOL?.id;
    };
    expect(picked(undefined)).toBe("aleemaan");
    for (const id of Object.keys(SCHOOLS)) expect(picked(id), `${id} needs a case in src/schools/index.ts`).toBe(id);
  });

  test("the list of every school is read by the build alone: a screen that imported it would send every school's profile to every visitor", () => {
    const readers = sources("src").filter((file) => /schools\/all["']/.test(fs.readFileSync(path.join(ROOT, file), "utf8")));
    expect(readers).toEqual([]);
  });

  test("a build made for one school does not start as another; the same school, or no variable, starts", () => {
    const run = (value: string | undefined, built: string) => {
      const exits: number[] = [];
      const said: string[] = [];
      const log = console.error;
      console.error = (text: string) => void said.push(text);
      try {
        checkSchoolOfBuild({ NEXT_PUBLIC_SCHOOL: value }, ((code: number) => void exits.push(code)) as (code: number) => never, built);
      } finally {
        console.error = log;
      }
      return { exits, said: said.join("\n") };
    };
    for (const value of [undefined, "", " ", "alihsan", " alihsan "])
      expect(run(value, "alihsan").exits, JSON.stringify(value)).toEqual([]);
    const wrong = run("alihsan", "aleemaan");
    expect(wrong.exits).toEqual([1]);
    expect(wrong.said).toContain('this build is for the school "aleemaan"');
    expect(wrong.said).toContain('NEXT_PUBLIC_SCHOOL is "alihsan"');
  });
});

test("AlEemaan is unchanged by the profiles: what its cookies, papers and messages were named before is what they are named now", () => {
  expect(SCHOOL.id).toBe("aleemaan"); // also the folder of every stored picture
  expect([SESSION_COOKIE_NAME, PORTAL_COOKIE_NAME]).toEqual(["aleemaan.session-token", "aleemaan.portal-session"]); // another name signs everybody out
  expect([SCHOOL.brand.name, SCHOOL.publicName]).toEqual(["AlEemaan", "Aleeman School"]);
  expect(SCHOOL.logo).toEqual({ src: "/school-site/aleeman-logo.png", width: 606, height: 412 });
  expect(DEFAULT_SCHOOL_NAME).toBe("Al-Eemaan Schools");
  expect(PAPER_HEADER).toEqual({
    primary: "Al-Eeman Nursery and Primary School",
    secondary: "Al-Eeman School of Science and Arabic Studies",
    address: "Kamjat Bus-Stop, Opeyemi Street, Off Gbagi Market, New Ife Road, Ibadan.",
    motto: "Second to none",
  });
  expect(SCHOOL.reportCard.arabicSheet).toEqual({
    en: { name: "Al-Eeman", rest: "School of Science and Arabic Studies" },
    ar: { name: "مدرسة الإيمان", rest: "للعلوم والدراسات العربية" },
  });
  expect([SCHOOL.printName.toUpperCase(), DEFAULT_SCHOOL_NAME.toUpperCase()]).toEqual(["AL-EEMAAN", "AL-EEMAAN SCHOOLS"]);
  expect(SCHOOL.messages).toEqual({ emailFrom: "Al-Eemaan School <notifications@aleemaan.sch.ng>", smsSender: "ALEEMAAN" });
  expect(SCHOOL.setup.branches.map((b) => `${b.name} ${b.code}`)).toEqual([
    "General Primary GENPRI",
    "General Secondary GENSEC",
    "Arabiyyah Primary ARBPRI",
    "Arabiyyah Secondary ARBSEC",
  ]);
  expect([SCHOOL.website, SCHOOL.arabicFrontPage, SCHOOL.initials]).toEqual([true, true, "AE"]);
  expect(SCHOOL.referencePrefix).toBe("alm"); // `alm_pay_…` and `alm_man_…`: tests/unit/finance-rules.spec.ts
  expect(SCHOOL.reportCard.cards.toSorted()).toEqual(LAYOUT_CODES.filter((c) => !["DEFAULT", "LEGACY"].includes(c)).toSorted()); // every printed card there is
});

for (const school of all) {
  test.describe(`the profile of ${school.id}`, () => {
    test("is filed under its own id, and what it names is safe where it is used", () => {
      expect(SCHOOLS[school.id]).toBe(school);
      expect(school.id).toMatch(/^[a-z][a-z0-9]*$/); // a cookie name and a folder name
      expect(school.initials).toMatch(/^[A-Z]{2}$/);
      expect(school.referencePrefix).toMatch(/^[a-z]{2,6}$/); // sent to the payment company, and in capitals it can be part of a receipt number
      expect(school.reportCard.cards.length).toBeGreaterThan(0);
      expect(school.messages.smsSender).toMatch(/^[A-Za-z0-9 ]{3,11}$/); // a sender name is at most 11 characters
      expect(school.printName).toMatch(/^[\x20-\x7e]+$/); // printed with a PDF's built-in font, which has no other letters
      expect(school.setup.branches.length).toBeGreaterThan(0);
      expect(new Set(school.setup.branches.map((b) => b.name.toLowerCase())).size).toBe(school.setup.branches.length);
      const codes = school.setup.branches.flatMap((b) => (b.code ? [b.code] : []));
      for (const code of codes) expect(code).toMatch(/^[A-Z0-9]{2,6}$/); // the database's own rule
      expect(new Set(codes).size).toBe(codes.length);
      if (school.logo) expect(fs.existsSync(path.join(ROOT, "public", school.logo.src)), school.logo.src).toBe(true);
    });

    test("has a word for everything that is always shown: none is left empty", () => {
      const { brand, publicName, printName, defaultName, setup, programExample } = school;
      const { name, tagline, description, login, landing } = brand;
      const shown = {
        name,
        tagline,
        description,
        headline: login.headline,
        blurb: login.blurb,
        publicName,
        printName,
        defaultName,
        programExample,
      };
      for (const [field, text] of Object.entries({ ...shown, sentence: setup.sentence }))
        expect(text.trim().length, field).toBeGreaterThan(1);
      expect([landing.covers.length, landing.people.length], "covers and people: their headings are always drawn").not.toContain(0);
    });

    test("has the website and the Arabic start page only if it is AlEemaan: both are written for it, with its telephone, its fees and its bank accounts", () => {
      expect([school.website, school.arabicFrontPage]).toEqual(school.id === "aleemaan" ? [true, true] : [false, false]);
    });

    test("its big word is found at the start of the names it prints, and is not repeated after it", () => {
      const { pattern, fallback } = school.reportCard.bigWord;
      expect(pattern.global || pattern.sticky).toBe(false); // such an expression remembers where it stopped, and would miss every second card
      for (const name of [school.reportCard.header.primary, school.reportCard.header.secondary, fallback]) {
        const m = pattern.exec(name);
        expect(m, name).not.toBeNull();
        expect((m![1] ?? "").trim().length, `${name}: the first group ( ) of the pattern is the word that is printed`).toBeGreaterThan(3);
        expect(pattern.test(name.slice(m![0].length)), name).toBe(false);
      }
    });

    test("the words of its front page: written out, no figure, no placeholder, no offer the app does not make, and sentences that end", () => {
      const l = school.brand.landing;
      const sentences = [
        l.lead,
        l.closingText,
        l.about.contactText,
        ...[...l.covers, ...l.people, ...l.about.programs, ...l.about.values].map((x) => x.text),
      ];
      const words = [
        ...sentences,
        l.title,
        l.description,
        l.eyebrow,
        l.headline,
        l.coversHeading,
        l.peopleHeading,
        l.closingHeading,
        l.about.contactHeading,
        ...[...l.covers, ...l.about.programs, ...l.about.values].map((x) => x.title),
        ...l.people.map((x) => x.who),
      ];
      for (const text of words) {
        expect(text, text).toBe(text.trim());
        expect(text.length, text).toBeGreaterThan(2);
        expect(text, text).not.toMatch(/ {2}|\d|lorem|todo|tbd|xxx/i);
        expect(text, text).not.toMatch(/sign ?up|register|\bfree\b|trial|pricing|subscribe|discount/i);
      }
      for (const text of sentences) expect(text, text).toMatch(/\.$/);
      expect(l.title.startsWith(school.brand.name), "the tab's title begins with brand.name").toBe(true);
      expect(l.title.length).toBeLessThanOrEqual(60);
      expect(l.description.length).toBeLessThanOrEqual(160);
    });

    test("says nothing of another school", () => {
      const text = JSON.stringify(school, (_key, value) => (value instanceof RegExp ? value.source : value));
      expect(text, `the words of ${school.id} belong in MARKS, at the top of this file`).toMatch(marksOf(school.id));
      for (const other of all.filter((o) => o !== school)) expect(text, other.id).not.toMatch(marksOf(other.id));
    });
  });
}

test("a stamp is a school's signature: AlEemaan prints its own by default, and a school that has given none prints none", () => {
  expect(defaultStampOf("aleemaan")).toMatch(/^data:image\/png;base64,/);
  for (const id of ["alihsan", "constructor", ""]) expect(defaultStampOf(id), id).toBeNull();
});

test("the card masters a new database starts with take the school's own word, a changed one is left alone, and AlEemaan's are not touched", async () => {
  const asked: { where: { description?: unknown }; data: { description?: unknown } }[] = [];
  const tx = { schoolResultTemplate: { updateMany: async (args: (typeof asked)[number]) => void asked.push(args) } };
  const name = (word?: string) => nameSeededMasters(tx as unknown as Parameters<typeof nameSeededMasters>[0], word);
  await name();
  expect(asked).toEqual([]);
  await name("Ihsan");
  expect(asked.map((a) => a.where.description)).toEqual(SEED_TEMPLATES.map((t) => t.description)); // only a row that still says what the migration wrote
  expect(asked.map((a) => a.data.description)).toEqual([
    "Ihsan pre-school report card",
    "Ihsan basic school report card",
    "Ihsan junior secondary report card",
    "Ihsan senior secondary report card",
  ]);
});

test("the cards a new school starts with are the ones in its profile: the set-up archives the others, and AlEemaan, which has them all, archives none", async () => {
  type Row = { layoutCode: string; archivedAt: Date | null };
  const after = async (cards?: readonly string[]) => {
    const rows: Row[] = LAYOUT_CODES.map((layoutCode) => ({ layoutCode, archivedAt: null })).filter(
      (r) => !["DEFAULT", "LEGACY"].includes(r.layoutCode),
    );
    const updateMany = async (args: { where: { archivedAt: null; layoutCode: { notIn: string[] } }; data: { archivedAt: Date } }) => {
      expect(args.where.archivedAt).toBeNull();
      for (const r of rows) if (!args.where.layoutCode.notIn.includes(r.layoutCode)) r.archivedAt = args.data.archivedAt;
    };
    await keepOwnCards({ schoolResultTemplate: { updateMany } } as unknown as Parameters<typeof keepOwnCards>[0], cards);
    return rows.filter((r) => r.archivedAt === null).map((r) => r.layoutCode);
  };
  expect(await after()).toHaveLength(7);
  expect(await after(SCHOOLS.alihsan.reportCard.cards)).toEqual(["PRESCHOOL", "BASIC", "ARABIC_PRIMARY"]);
});

test("the set-up page does both before it makes a branch's cards from the masters: for AlEemaan neither changes anything, so no other test would notice one missing", () => {
  const code = fs.readFileSync(path.join(ROOT, "src/app/api/v1/setup/route.ts"), "utf8");
  const order = ["await nameSeededMasters(tx);", "await keepOwnCards(tx);", "ensureReportTemplates(b.id, tx)"].map((call) =>
    code.indexOf(call),
  );
  expect(order).not.toContain(-1);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
});

test("a school's fees and bank accounts are read by its page alone, which gives them to the screen: a browser script that reached them would be a public file in the build of every school", () => {
  const readers = sources("src").filter((file) => importsOf(file).includes("src/lib/school-site/fees"));
  expect(readers).toEqual(["src/app/(marketing)/(site)/admissions/page.tsx"]);
});

// ---- the shared code names no school ----

/// The files that may name a school besides its profile and the two that choose one (`all.ts`, `index.ts`), and why.
const OWN: Record<string, readonly string[]> = {
  aleemaan: [
    ...["", "about/", "admissions/", "anthem/", "contact/", "oldstudents/", "our-academics/", "subjects/", "vacancy/"].map(
      (page) => `src/app/(marketing)/(site)/${page}page.tsx`, // its website, which no other school's build shows (lib/school-site/website.ts)
    ),
    "src/components/site/SiteFooter.tsx",
    "src/lib/school-site/nav.ts",
    "src/lib/school-site/fees.ts",
    "src/lib/landing-ar.ts", // shown only by a school with an Arabic front page
    "src/lib/results/seed-templates.ts", // what the migrations were made from
    "src/lib/results/school-seeds.ts", // replaces that name with the school's own
  ],
};
const ownFiles = (id: string) => ["src/schools/all.ts", "src/schools/index.ts", `src/schools/${id}.ts`, ...(OWN[id] ?? [])];
/// Names inside the program that no person is shown: the browser's own storage keys and channels (each school has its own address, so they never meet), stand-ins for tests, and a retired default that is
/// refused. They keep the first name this code had.
const INTERNAL = new Set([
  "aleemaan-auth",
  "aleemaan.search.recent",
  "aleemaan_quick_notes",
  "aleemaan.view.",
  "aleemaan:view",
  "aleemaan:unlisted:",
  "aleemaan.progress.display",
  "aleemaan.imageStore.memory",
  "test@aleemaan.internal",
  "mock_sk_test_aleemaan_secret",
  "aleemaan-portal-secure-hmac-secret-salt-2026",
]);

const sources = (dir: string, kind = /\.tsx?$/): string[] =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const at = `${dir}/${e.name}`;
    return e.isDirectory() ? sources(at, kind) : kind.test(e.name) ? [at] : [];
  });

/// A run of letters and figures as a picture has it when it is written into the code (base64), in one line or cut into many. A long path of folders has few figures.
const pictureRuns = (code: string) => (code.match(/[A-Za-z0-9+/]{60,}/g) ?? []).filter((run) => (run.match(/\d/g) ?? []).length > 3);

/// The files whose values a file takes, however it asks for them (types are gone once the app is built).
function importsOf(file: string): string[] {
  const code = fs.readFileSync(path.join(ROOT, file), "utf8");
  const asked = [...code.matchAll(/(?:\b(?:import|export) (?!type )[^;]*?from\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g)].map((m) => m[1]);
  return asked.map((from) => (from.startsWith(".") ? path.posix.join(path.posix.dirname(file), from) : from.replace(/^@\//, "src/")));
}

/// Every piece of text a file can show or send: strings, templates, text between tags and expressions. Comments are not text.
function textsOf(name: string, code: string): { line: number; text: string }[] {
  if (!/\.tsx?$/.test(name)) return [{ line: 1, text: code.replace(/\/\*[\s\S]*?\*\//g, "") }]; // a style sheet, a list of words
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { line: number; text: string }[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node) ||
      ts.isJsxText(node) ||
      ts.isRegularExpressionLiteral(node)
    )
      out.push({ line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.text.trim() });
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out.filter((t) => !/^[A-Za-z0-9+/=]{60,}$/.test(t.text)); // a line of a picture is not words: the test about pictures looks after those
}

test("the reader finds a name in a string, a template, an attribute and the text of a tag, and not in a comment", () => {
  const code =
    'const a = "AlEemaan"; /* AlEemaan */ const b = `x ${a} AlEemaan`; // AlEemaan\nexport const C = () => <p title="AlEemaan">Al-Eeman</p>;';
  expect(textsOf("x.tsx", code).filter((t) => MARKS.aleemaan.test(t.text))).toHaveLength(4);
});

test("no shared file names a school: what a school is called comes from its profile (src/schools), or it would show on every other school's screens", () => {
  const found: string[] = [];
  for (const file of sources("src", /\.(tsx?|m?js|css|json)$/)) {
    const texts = textsOf(file, fs.readFileSync(path.join(ROOT, file), "utf8"));
    for (const [id, mark] of Object.entries(MARKS))
      if (!ownFiles(id).includes(file))
        for (const t of texts) if (mark.test(t.text) && !INTERNAL.has(t.text)) found.push(`${file}:${t.line} ${t.text.slice(0, 80)}`);
  }
  expect(found).toEqual([]);
});

test("every file that is a school's own still is: a listed file exists and names that school", () => {
  for (const id of Object.keys(OWN))
    for (const file of ownFiles(id))
      expect(
        textsOf(file, fs.readFileSync(path.join(ROOT, file), "utf8")).some((t) => marksOf(id).test(t.text)),
        file,
      ).toBe(true);
});

test("a picture written into the code is a school's own (a logo, a stamp with a signature), so only the two files that keep them by school hold one", () => {
  const holding = sources("src").filter((file) => pictureRuns(fs.readFileSync(path.join(ROOT, file), "utf8")).length > 0);
  const nobodys = "src/lib/storage/cloudinary.ts"; // one pixel, to try the store with
  expect(holding.toSorted()).toEqual(["src/lib/brand-icon.ts", "src/lib/signatures/default-stamp.ts", nobodys]);
});

test("every page of the website asks whether this school has one before it draws anything or names its tab", () => {
  const dir = "src/app/(marketing)/(site)";
  const pages = sources(dir).filter((f) => f.endsWith("/page.tsx") && f !== `${dir}/select-role/page.tsx`); // that one is every school's
  expect(pages.length).toBeGreaterThanOrEqual(9);
  for (const file of pages) {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8");
    expect(code, file).toMatch(/export default (async )?function \w+\([^)]*\) \{\n {2}websiteOnly\(\);\n/);
    expect(code, file).toMatch(/export const metadata: Metadata = websiteMetadata\(/);
  }
});
