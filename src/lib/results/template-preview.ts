import { ensureDefaultReportCardLayouts } from "@/lib/settings/approvals";
import { branchDefaultScale, branchDefaultScheme, marksSetupFor } from "@/lib/academics/marks-setup";
import { ConflictError } from "@/lib/academics/structure";
import { orderBySubjectAdded } from "@/lib/academics/report-card-rules";
import { prisma } from "@/lib/db";
import { profileFor } from "@/lib/settings/branch-profile";
import { layoutOfTemplate, listTemplates, liveScale, liveScheme } from "@/lib/results/templates";
import { sampleCard, sampleSubjects, type SampleSubject } from "@/lib/results/template-preview-rules";
import type { Definition } from "@/lib/results/school-templates-rules";
import { mergeLayoutOptions, type LayoutOptions } from "@/lib/results/templates-rules";
import type { Card } from "@/components/results/ReportCard";

// Previews of report card templates with empty scores (task 0160). Read only: the template, its classes' subjects, the scheme and scale a class would use, and the school's details. No
// pupil, result or signature is read.

export type TemplatePreview = {
  templateId: string;
  name: string;
  /// The classes that use the template; the card shows one of them.
  classes: { id: string; name: string }[];
  classGroupId: string | null;
  /// What the reader should know about this sample: stand-ins, or why marks cannot be entered.
  notes: string[];
  card: Card;
};

const num = (v: { toString(): string }) => Number(v.toString());
type Band = { minScore: { toString(): string }; maxScore: { toString(): string }; letter: string; remark: string };
const legendOf = (bands: readonly Band[]) =>
  bands.map((b) => ({ min: num(b.minScore), max: num(b.maxScore), letter: b.letter, remark: b.remark }));

const SAMPLE_SUBJECTS_NOTE = "The subjects are samples.";

async function schoolDetails(branchId: string): Promise<Card["school"]> {
  const profile = await profileFor(branchId);
  const { principal, motto, address, phone } = profile.values;
  return { name: profile.schoolName, principal, motto, address, phone };
}

async function classSubjects(branchId: string, classGroupId: string): Promise<SampleSubject[]> {
  const offered = await prisma.subjectOffering.findMany({
    where: { branchId, classGroupId, subject: { archivedAt: null } },
    select: {
      subjectId: true,
      createdAt: true,
      sortOrder: true,
      subject: { select: { name: true, arabicText: true, catalog: { select: { arabicText: true } } } },
    },
  });
  return orderBySubjectAdded(
    offered,
    new Map(offered.map((o) => [o.subjectId, o.createdAt.getTime()])),
    new Map(offered.flatMap((o) => (o.sortOrder === null ? [] : [[o.subjectId, o.sortOrder] as [string, number]]))),
  ).map((o) => ({ id: o.subjectId, name: o.subject.name, arabicText: o.subject.arabicText ?? o.subject.catalog?.arabicText ?? null }));
}

/// The scheme and scale a template's card is drawn with. For a class: what that class's marks would use. Where that cannot be worked out (archived), the branch's usual ones stand in and the
/// reason is told.
async function marksFor(branchId: string, template: { schemeId: string | null; gradeScaleId: string | null }, classGroupId: string | null) {
  const notes: string[] = [];
  let scheme: { totalMax: { toString(): string }; components?: { name: string; maxScore: { toString(): string } }[] } | null = null;
  let scale: { bands: Band[] } | null = null;
  if (classGroupId) {
    try {
      ({ scheme, scale } = await marksSetupFor(branchId, classGroupId));
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      notes.push(error.message);
    }
  } else {
    if (template.schemeId) {
      scheme = await liveScheme(branchId, template.schemeId);
      if (!scheme) notes.push("This template's marks scheme is archived. Choose another in Results > Templates.");
    }
    if (template.gradeScaleId) {
      scale = await liveScale(branchId, template.gradeScaleId);
      if (!scale) notes.push("This template's grade scale is archived. Choose another in Results > Templates.");
    }
  }
  scheme ??= await branchDefaultScheme(branchId);
  scale ??= await branchDefaultScale(branchId);
  if (!scheme) notes.push("This branch has no marks scheme yet, so the card shows marks out of 100.");
  if (!scale) notes.push("This branch has no grade scale yet, so the card shows no grading key.");
  const caParts = (scheme?.components ?? []).map((c) => ({ name: c.name, max: num(c.maxScore) }));
  return { totalMax: scheme ? num(scheme.totalMax) : 100, caParts, legend: scale ? legendOf(scale.bands) : [], notes };
}

/// The term printed on the card: the branch's current one in the active session.
async function samplePeriod(branchId: string): Promise<Card["period"]> {
  const period = await prisma.academicPeriod.findFirst({
    where: { branchId, archivedAt: null, session: { status: "ACTIVE" } },
    orderBy: [{ isCurrent: "desc" }, { ordinal: "asc" }],
    select: { id: true, label: true, session: { select: { label: true, arabicText: true } } },
  });
  return period
    ? { id: period.id, label: period.label, session: period.session.label, sessionArabicText: period.session.arabicText }
    : { id: "sample", label: "Term", session: "—" };
}

/// Every live template of the branch, or one of them; `classGroupId` picks the class shown (one of the template's, else its first). Null when the branch or the template is not there.
export async function previewBranchTemplates(
  branchId: string,
  templateId?: string,
  classGroupId?: string,
): Promise<TemplatePreview[] | null> {
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, name: true } });
  if (!branch) return null;
  const listed = await listTemplates(branchId);
  const wanted = listed.templates.filter((t) => !t.archived && (!templateId || t.id === templateId));
  if (templateId && wanted.length === 0) return null;
  const [school, period] = await Promise.all([schoolDetails(branchId), samplePeriod(branchId)]);
  const previews: TemplatePreview[] = [];
  for (const { id } of wanted) {
    const template = await prisma.resultTemplate.findFirstOrThrow({
      where: { id, branchId },
      include: {
        traitGroups: {
          orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
          select: {
            id: true,
            title: true,
            showSign: true,
            traits: { where: { archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } },
          },
        },
      },
    });
    const classes = listed.coverage.filter((c) => c.templateId === id).map((c) => ({ id: c.classGroupId, name: c.name }));
    const chosen = classes.find((c) => c.id === classGroupId)?.id ?? classes[0]?.id ?? null;
    const [layout, marks, group, offered] = await Promise.all([
      layoutOfTemplate(branchId, template),
      marksFor(branchId, template, chosen),
      chosen
        ? prisma.classGroup.findFirst({ where: { id: chosen, branchId }, select: { name: true, gradeLabel: true, arabicText: true } })
        : null,
      chosen ? classSubjects(branchId, chosen) : [],
    ]);
    const notes = [...marks.notes];
    const subjects = offered.length > 0 ? offered : sampleSubjects(layout.code);
    if (offered.length === 0)
      notes.push(
        chosen ? `This class has no subjects yet. ${SAMPLE_SUBJECTS_NOTE}` : `No class uses this template. ${SAMPLE_SUBJECTS_NOTE}`,
      );
    previews.push({
      templateId: id,
      name: template.name,
      classes,
      classGroupId: chosen,
      notes,
      card: sampleCard({
        school,
        branch,
        classOf: group ? { group: group.name, arm: "", gradeLabel: group.gradeLabel, arabicText: group.arabicText } : null,
        period,
        subjects,
        totalMax: marks.totalMax,
        caParts: marks.caParts,
        traits: template.traitGroups.filter((g) => g.traits.length > 0),
        legend: marks.legend,
        layout,
      }),
    });
  }
  return previews;
}

async function masterLayout(code: string | null, options: LayoutOptions | null): Promise<NonNullable<Card["layout"]>> {
  await ensureDefaultReportCardLayouts();
  const layout = await prisma.reportCardLayout.findUnique({ where: { code: code ?? "DEFAULT" } });
  const base = layout && typeof layout.options === "object" && layout.options !== null ? (layout.options as LayoutOptions) : {};
  return {
    code: layout?.code ?? "DEFAULT",
    name: layout?.name ?? "Standard Layout",
    isLegacy: layout?.isLegacy ?? false,
    options: mergeLayoutOptions(base, code ? options : null) as Record<string, boolean>,
  };
}

/// Every live school template, or one of them. It has no branch, classes or subjects of its own: the school-wide details and sample subjects stand in.
export async function previewSchoolTemplates(templateId?: string): Promise<TemplatePreview[] | null> {
  const masters = await prisma.schoolResultTemplate.findMany({
    where: { archivedAt: null, ...(templateId ? { id: templateId } : {}) },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  if (templateId && masters.length === 0) return null;
  const school = await schoolDetails("");
  const previews: TemplatePreview[] = [];
  for (const master of masters) {
    const definition = master.definition as Definition;
    const layout = await masterLayout(master.layoutCode, master.layoutOptions as LayoutOptions | null);
    const notes = [SAMPLE_SUBJECTS_NOTE];
    if (!definition.scheme) notes.push("Each branch uses its own marks scheme; the card shows marks out of 100.");
    if (!definition.scale) notes.push("Each branch uses its own grade scale, so no grading key is shown.");
    previews.push({
      templateId: master.id,
      name: master.name,
      classes: [],
      classGroupId: null,
      notes,
      card: sampleCard({
        school,
        branch: { id: "school", name: school.name },
        classOf: null,
        period: { id: "sample", label: "Term", session: "—" },
        subjects: sampleSubjects(layout.code),
        totalMax: definition.scheme?.totalMax ?? 100,
        caParts: definition.scheme?.components.map((c) => ({ name: c.name, max: c.maxScore })),
        traits: definition.groups.map((g) => ({
          id: g.key,
          title: g.title,
          showSign: g.showSign,
          traits: g.traits.map((t) => ({ id: `${g.key}-${t.key}`, name: t.name })),
        })),
        legend: definition.scale
          ? [...definition.scale.bands].sort((a, b) => a.min - b.min).map(({ min, max, letter, remark }) => ({ min, max, letter, remark }))
          : [],
        layout,
      }),
    });
  }
  return previews;
}
