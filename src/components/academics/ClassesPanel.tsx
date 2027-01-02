"use client";

import { useSearchQuery } from "@/components/ui/useSearchQuery";
import { ArabicTextField } from "@/components/ui/ArabicTextField";
import { OptionalSubjectsDialog } from "@/components/academics/OptionalSubjectsDialog";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useNotice } from "@/components/ui/Toaster";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/CheckboxField";
import { Dialog } from "@/components/ui/Dialog";
import { BulkImportDialog } from "@/components/bulk/BulkImportDialog";
import { InfoTip } from "@/components/ui/InfoTip";
import type { InfoTipKey } from "@/components/ui/info-tips";
import { Collection, Item, ItemTile } from "@/components/ui/Collection";
import { BookOpenIcon, GraduationCapIcon, LayersIcon, PencilIcon, PlusIcon, UserIcon, UsersIcon } from "@/components/ui/icons";
import { TONE } from "@/components/ui/tone";
import { BranchPicker } from "@/components/ui/BranchPicker";
import { ListToolbar } from "@/components/ui/ListToolbar";
import { ExportButton } from "@/components/bulk/ExportButton";
import { Pager, paginate } from "@/components/ui/Pager";
import { useCollectionView } from "@/components/ui/useCollectionView";
import { ViewToggle } from "@/components/ui/ViewToggle";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { getJson, problemFor, sendJson, type Reply } from "@/components/auth/postJson";
import { say, type BranchChoice } from "@/components/academics/common";
import { ClassTemplateDialog } from "@/components/results/ClassTemplateDialog";
import { useClassTemplates } from "@/components/results/useClassTemplates";
import { classEntity } from "@/lib/bulk/classes";
import { subjectEntity } from "@/lib/bulk/subjects";
import { AddFromCatalogDialog, TagChips } from "@/components/academics/SubjectCatalogDialogs";
import { SwitchField } from "@/components/ui/SwitchField";
import { armLabel, classLabel, isHiddenArm } from "@/lib/academics/class-label";
import { ArchivedItems } from "@/components/academics/ArchivedItems";
import { AddToClassesDialog, type AddTarget } from "@/components/academics/AddToClassesDialog";
import { SubjectClassesDialog, type SubjectClasses } from "@/components/academics/SubjectClassesDialog";
import { SubjectTeachersDialog, type TeacherTarget } from "@/components/academics/SubjectTeachersDialog";
import { CategoriesDialog } from "@/components/academics/CategoriesDialog";
import { SubjectCategoriesDialog } from "@/components/academics/SubjectCategoriesDialog";
import type { SubjectRule } from "@/lib/academics/arm-subjects-rules";
import { toneOf, type Category } from "@/components/academics/class-category-types";
import { Lead, Second } from "@/components/names/Names";
import { ClassSchoolDaysDialog, useSchoolDays } from "@/components/academics/SchoolDays";
import { describeSchoolDays } from "@/lib/academics/school-days-rules";

// The Academics page's lists and dialogs (Slice P1): classes with their arms and subjects, and the branch's subjects. Presentation only - the academics API
// enforces who may read and change what, and every outcome (duplicate name, archived parent, signed out, offline) has its own honest message.

type Arm = {
  id: string;
  name: string;
  capacity: number | null;
  /// The arm of a class used without arms (task 0132): left out of the arm list while it is the class's only arm.
  isDefault?: boolean;
  arabicText?: string | null;
  archivedAt: string | null;
  enrolments: number;
  /// The arm's category (task 0162), or none.
  categoryId?: string | null;
  /// The one who signs the arm's report cards, and all its class teachers (task 0152).
  classTeacher: { id: string; name: string } | null;
  classTeachers: { id: string; name: string; signs: boolean }[];
};
type ClassGroup = {
  id: string;
  name: string;
  sortOrder: number;
  gradeLabel?: string | null;
  arabicText?: string | null;
  archivedAt: string | null;
  subjectIds: string[];
  /// For each subject: optional or required, and the categories it is for (none = every arm) (task 0162).
  subjectRules?: SubjectRule[];
  /// The days this class is held when they differ from the branch's (task 0200); empty = the branch's.
  schoolDays: number[];
  arms: Arm[];
};
/// `department`: where the subject belongs, when the branch uses departments (task 0101 D7); set from the Departments tab.
type Subject = {
  id: string;
  name: string;
  code: string | null;
  /// Its own Arabic name, and its catalogue entry's, which is shown while it has none (task 0138).
  arabicText?: string | null;
  catalogArabicText?: string | null;
  archivedAt: string | null;
  department?: { id: string; name: string } | null;
  /// The tags of the catalogue entry it is linked to (task 0119): labels only.
  tags?: string[];
};
type Editing =
  | { kind: "class"; item: ClassGroup | null }
  | { kind: "arm"; classGroup: ClassGroup; item: Arm | null }
  | { kind: "subject"; item: Subject | null }
  | { kind: "offerings"; classGroup: ClassGroup }
  | { kind: "teacher"; classGroup: ClassGroup; arm: Arm }
  | null;

const same = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase());

/// One view of the branch's academic set-up: its classes (with arms and the subjects each studies) or its subjects. The Academics page puts them on their own tabs; both load the
/// same branch data because a class lists subject names and a subject says how many classes study it. Search, the filters and the page are the browser's: a branch has tens of rows.
export function ClassesPanel({
  branches,
  view,
  branchId,
  onBranchChange,
  autoNew = false,
  onAutoNewDone,
  initialQuery = "",
}: {
  branches: BranchChoice[];
  view: "classes" | "subjects";
  branchId: string;
  onBranchChange: (id: string) => void;
  /// Open the New class form at once (a shortcut from the Overview). Used once.
  autoNew?: boolean;
  onAutoNewDone?: () => void;
  /// The search a link opens the list with (the top-bar search, task 0113).
  initialQuery?: string;
}) {
  const router = useRouter();
  const branch = branches.find((b) => b.id === branchId) ?? branches[0];
  const [groups, setGroups] = useState<ClassGroup[] | null>(null);
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [unmatched, setUnmatched] = useState(0);
  // Result templates (task 0116): which template each class uses, and the class whose template is being chosen.
  const templates = useClassTemplates(branchId, view === "classes");
  const [templateOf, setTemplateOf] = useState<ClassGroup | null>(null);
  // Whose subject teachers are being set (task 0139): an arm (Classes tab) or a subject (Subjects tab).
  const [teachersOf, setTeachersOf] = useState<TeacherTarget | null>(null);
  // The subject being put on classes from its row (task 0179).
  const [addingTo, setAddingTo] = useState<AddTarget | null>(null);
  // A class that has one real arm, asked to be used without arms (task 0135): confirmed first, because the arm's name stops being shown.
  const [converting, setConverting] = useState<ClassGroup | null>(null);
  // A class asked to be deleted (task 0135): confirmed first; the server refuses a class anything is connected to and says what.
  const [deleting, setDeleting] = useState<ClassGroup | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // The subject whose classes are shown (task 0154).
  const [classesOf, setClassesOf] = useState<SubjectClasses | null>(null);
  // A subject to delete for good, live or archived.
  const [deletingSubject, setDeletingSubject] = useState<{ path: string; what: string } | null>(null);
  const [subjectDeleteError, setSubjectDeleteError] = useState<string | null>(null);
  const [subjectDeletePending, setSubjectDeletePending] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  // An arm asked to be deleted (task 0136): confirmed first; the server refuses an arm anything is connected to and says what.
  const [deletingArm, setDeletingArm] = useState<{ classGroup: ClassGroup; arm: Arm } | null>(null);
  const [armDeleteError, setArmDeleteError] = useState<string | null>(null);
  const [armDeletePending, setArmDeletePending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useNotice();
  // The class whose optional subjects are being set (task 0148).
  const [optionalOf, setOptionalOf] = useState<ClassGroup | null>(null);
  // The class whose own school days are being set (task 0200), and the branch's days it follows otherwise.
  const [daysOf, setDaysOf] = useState<ClassGroup | null>(null);
  const school = useSchoolDays(view === "classes" ? branchId : null);
  // Class categories (task 0162): the branch's list, the window that manages them, the class whose subjects are being set by category and the list filter.
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [subjectCatsOf, setSubjectCatsOf] = useState<ClassGroup | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [editing, setEditing] = useState<Editing>(autoNew && view === "classes" && branch.canEdit ? { kind: "class", item: null } : null);
  useEffect(() => {
    if (autoNew) onAutoNewDone?.();
  }, [autoNew, onAutoNewDone]);
  // "Add many" (task 0084): whether the dialog is open, and a key that gives each opening a clean dialog.
  const [bulk, setBulk] = useState<{ open: boolean; key: number }>({ open: false, key: 0 });
  const [search, setSearch] = useSearchQuery(initialQuery);
  const [tagFilter, setTagFilter] = useState(""); // subjects: a catalogue tag, or ""
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [gap, setGap] = useState(""); // classes: "" | "noSubjects" | "noArms"; subjects: "" | "unused"
  const [page, setPage] = useState(1);
  // List or grid, and how many to a page: remembered per list (task 0089). Classes read best as cards, subjects as rows.
  const layout = useCollectionView(`academics-${view}`, { defaultView: view === "classes" ? "grid" : "list", page, onPage: setPage });

  const load = useCallback(async () => {
    const [g, s, c] = await Promise.all([
      getJson(`/api/v1/academics/class-groups?branchId=${encodeURIComponent(branchId)}`),
      getJson(`/api/v1/academics/subjects?branchId=${encodeURIComponent(branchId)}`),
      getJson(`/api/v1/academics/class-categories?branchId=${encodeURIComponent(branchId)}&includeArchived=true`),
    ]);
    if (!g.ok || !s.ok) {
      setError(say(g.ok ? s : g, "Couldn't load this branch."));
      return;
    }
    setError(null);
    setGroups(g.data!.classGroups as ClassGroup[]);
    setUnmatched(g.data!.unmatchedEnrolments as number);
    setSubjects(s.data!.subjects as Subject[]);
    // The categories are an extra: a list that cannot be read leaves the classes working as they were.
    setCategories(c.ok ? (c.data!.categories as Category[]) : []);
  }, [branchId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on a branch change is exactly what this effect is for
    setGroups(null);
    setSubjects(null);
    void load();
  }, [load]);

  async function archive(path: string, archived: boolean, what: string) {
    const reply = await sendJson(path, "PATCH", { archived });
    setNotice(
      reply.ok
        ? { variant: "success", text: `${what} ${archived ? "archived" : "restored"}.` }
        : { variant: "error", text: say(reply, "That didn't work.") },
    );
    await load();
  }
  async function switchToNoArms(g: ClassGroup) {
    const reply = await sendJson(`/api/v1/academics/class-groups/${g.id}/without-arms`, "POST");
    setNotice(
      reply.ok
        ? { variant: "success", text: `${g.name} is now used without arms: its pupils go straight into the class.` }
        : { variant: "error", text: say(reply, "That didn't work.") },
    );
    await load();
  }
  async function confirmConvert() {
    if (!converting) return;
    await switchToNoArms(converting);
    setConverting(null);
  }
  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    setDeleteError(null);
    const reply = await sendJson(`/api/v1/academics/class-groups/${deleting.id}`, "DELETE");
    setDeletePending(false);
    if (!reply.ok) return setDeleteError(say(reply, "That didn't work."));
    const name = deleting.name;
    setDeleting(null);
    setNotice({ variant: "success", text: `${name} deleted.` });
    await load();
  }
  const askDeleteSubject = (path: string, what: string) => (setSubjectDeleteError(null), setDeletingSubject({ path, what }));
  async function confirmDeleteSubject() {
    if (!deletingSubject) return;
    setSubjectDeletePending(true);
    setSubjectDeleteError(null);
    const reply = await sendJson(deletingSubject.path, "DELETE");
    setSubjectDeletePending(false);
    if (!reply.ok) return setSubjectDeleteError(say(reply, "That didn't work."));
    const name = deletingSubject.what;
    setDeletingSubject(null);
    setNotice({ variant: "success", text: `${name} deleted.` });
    await load();
  }
  async function confirmDeleteArm() {
    if (!deletingArm) return;
    setArmDeletePending(true);
    setArmDeleteError(null);
    const reply = await sendJson(`/api/v1/academics/arms/${deletingArm.arm.id}`, "DELETE");
    setArmDeletePending(false);
    if (!reply.ok) return setArmDeleteError(say(reply, "That didn't work."));
    const where = classLabel(deletingArm.classGroup.name, deletingArm.arm);
    setDeletingArm(null);
    setNotice({ variant: "success", text: `${where} deleted.` });
    await load();
  }
  const done = async (text: string) => {
    setEditing(null);
    setNotice({ variant: "success", text });
    await load();
  };
  const subjectName = (id: string) => subjects?.find((s) => s.id === id)?.name ?? "";
  const usedBy = (id: string) => (groups ?? []).filter((g) => g.subjectIds.includes(id)).length;
  const showClasses = (name: string, archived: boolean, on: readonly { id: string; name: string; archived?: boolean }[]) =>
    setClassesOf({
      name,
      archived,
      classes: on.map((c) => ({ ...c, arms: groups?.find((g) => g.id === c.id)?.arms.filter((a) => !a.archivedAt) ?? [] })),
    });

  const clearFilters = () => {
    setSearch("");
    setGap("");
    setTagFilter("");
    setCategoryFilter("");
    setPage(1);
  };
  const filtered = search.trim() !== "" || gap !== "" || tagFilter !== "" || categoryFilter !== "";
  const liveCategories = categories.filter((c) => !c.archivedAt);
  const categoryOf = (id: string | null | undefined) => categories.find((c) => c.id === id);
  const onlyHiddenArm = (g: ClassGroup) => (g.arms.length > 0 && g.arms.every((a) => a.isDefault) ? g.arms[0] : undefined);
  /// The "Category" box of a form that edits an arm (or a class used without arms). Not drawn while the branch has no category to pick or to take off.
  const categoryChoice = (arm: { categoryId?: string | null } | undefined) =>
    arm && (liveCategories.length > 0 || arm.categoryId)
      ? {
          label: "Category",
          initial: arm.categoryId ?? "",
          options: [
            { value: "", label: "No category" },
            ...categories
              .filter((c) => !c.archivedAt || c.id === arm.categoryId)
              .map((c) => ({ value: c.id, label: c.archivedAt ? `${c.name} (archived)` : c.name })),
          ],
        }
      : undefined;

  const shownGroups = (groups ?? []).filter(
    (g) =>
      (search.trim() === "" ||
        same(g.name, search) ||
        same(g.arabicText ?? "", search) ||
        g.arms.some((a) => !isHiddenArm(a) && same(a.name, search)) ||
        g.subjectIds.some((id) => same(subjectName(id), search))) &&
      (gap === "" || (gap === "noSubjects" ? g.subjectIds.length === 0 : g.arms.length === 0)) &&
      (categoryFilter === "" || g.arms.some((a) => !a.archivedAt && a.categoryId === categoryFilter)),
  );
  const shownSubjects = (subjects ?? []).filter(
    (s) =>
      (search.trim() === "" ||
        same(s.name, search) ||
        same(s.code ?? "", search) ||
        same(s.arabicText ?? s.catalogArabicText ?? "", search)) &&
      (gap === "" || usedBy(s.id) === 0) &&
      (tagFilter === "" || (s.tags ?? []).includes(tagFilter)),
  );
  const classPage = paginate(shownGroups, page, layout.size);
  const subjectPage = paginate(shownSubjects, page, layout.size);

  const picker = (
    <BranchPicker
      branches={branches}
      value={branchId}
      onChange={(id) => {
        setNotice(null);
        clearFilters();
        onBranchChange(id);
      }}
    />
  );

  return (
    <div className="space-y-6">
      {picker}
      <div aria-live="polite" className="empty:hidden">
        {notice && <Alert variant={notice.variant}>{notice.text}</Alert>}
        {error && <Alert variant="error">{error}</Alert>}
      </div>

      {view === "classes" ? (
        <section aria-labelledby="classes-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 id="classes-heading" className="text-lg font-semibold tracking-tight text-fg">
                Classes and arms
              </h2>
              <InfoTip tip="academics.classes" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(branch.canEdit || liveCategories.length > 0) && (
                <Button variant="secondary" onClick={() => setCategoriesOpen(true)}>
                  Categories
                </Button>
              )}
              {branch.canEdit && (
                <>
                  <Button variant="secondary" onClick={() => setBulk((b) => ({ open: true, key: b.key + 1 }))}>
                    Add many
                  </Button>
                  <Button onClick={() => setEditing({ kind: "class", item: null })}>New class</Button>
                </>
              )}
            </div>
          </div>
          <ListToolbar
            searchValue={search}
            onSearch={(v) => (setSearch(v), setPage(1))}
            searchPlaceholder="Search classes, arms or subjects"
            activeCount={(gap === "" ? 0 : 1) + (categoryFilter === "" ? 0 : 1)}
            onClear={clearFilters}
            trailing={
              <>
                {branch.canEdit && (
                  <ExportButton
                    kind="classes"
                    branchId={branch.id}
                    branchName={branch.name}
                    shownCount={groups === null ? null : shownGroups.length}
                    shown={() => ({ ids: shownGroups.map((g) => g.id) })}
                  />
                )}
                <ViewToggle view={layout.view} onChange={layout.setView} />
              </>
            }
          >
            <SelectField
              label="Set-up"
              value={gap}
              onChange={(e) => (setGap(e.target.value), setPage(1))}
              options={[
                { value: "", label: "All classes" },
                { value: "noSubjects", label: "No subjects set" },
                { value: "noArms", label: "No arms yet" },
              ]}
            />
            {liveCategories.length > 0 && (
              <SelectField
                label="Category"
                value={categoryFilter}
                onChange={(e) => (setCategoryFilter(e.target.value), setPage(1))}
                options={[{ value: "", label: "All categories" }, ...liveCategories.map((c) => ({ value: c.id, label: c.name }))]}
              />
            )}
          </ListToolbar>
          {unmatched > 0 && (
            <p className="text-sm text-fg-muted">
              {unmatched} {unmatched === 1 ? "enrolment names" : "enrolments name"} a class or arm that isn&apos;t set up here yet.
            </p>
          )}
          <p className="text-sm text-fg-muted" aria-live="polite">
            {groups === null ? " " : `${shownGroups.length} ${shownGroups.length === 1 ? "class" : "classes"}${filtered ? " match" : ""}`}
          </p>
          <Collection
            label="Classes"
            view={layout.view}
            state={groups === null ? "loading" : groups.length === 0 ? "empty" : shownGroups.length === 0 ? "nomatch" : "ready"}
            emptyText="No classes yet."
            noMatchText="No class matches."
            onClear={clearFilters}
          >
            {classPage.rows.map((g) => {
              const pupils = g.arms.reduce((n, a) => n + a.enrolments, 0);
              // A class used without arms has only its hidden default arm: shown as "No arms", not as an arm.
              const withoutArms = g.arms.length > 0 && g.arms.every((a) => a.isDefault);
              const shownArms = withoutArms ? [] : g.arms;
              const defaultArm = withoutArms ? g.arms.find((a) => a.isDefault) : undefined;
              // "Use without arms" is offered for a class with no arm yet and for one with exactly one arm (task 0135: that arm becomes the class's own group).
              const liveArms = g.arms.filter((a) => !a.archivedAt);
              const onlyArm = liveArms.length === 1 && !liveArms[0].isDefault ? liveArms[0] : null;
              const names = g.subjectIds.map(subjectName).filter(Boolean);
              return (
                <Item
                  key={g.id}
                  leading={
                    <ItemTile>
                      <GraduationCapIcon className="h-5 w-5" />
                    </ItemTile>
                  }
                  name={g.gradeLabel ? `${g.name} (${g.gradeLabel})` : g.name}
                  title={
                    <Lead english={g.gradeLabel ? `${g.name} (${g.gradeLabel})` : g.name} arabic={g.arabicText} branchId={branch.id} />
                  }
                  subtitle={
                    g.arabicText ? (
                      <Second english={g.gradeLabel ? `${g.name} (${g.gradeLabel})` : g.name} arabic={g.arabicText} branchId={branch.id} />
                    ) : undefined
                  }
                  factsStyle="stats"
                  badges={
                    g.schoolDays.length > 0 ? (
                      <span className="rounded-lg border border-info-line bg-info-bg px-2.5 py-0.5 text-xs font-semibold text-info-fg">
                        Held on {describeSchoolDays(g.schoolDays)}
                      </span>
                    ) : undefined
                  }
                  facts={[
                    {
                      label: withoutArms || g.arms.length !== 1 ? "arms" : "arm",
                      value: withoutArms ? "No" : g.arms.length,
                      tone: "info",
                      icon: <LayersIcon className="h-4 w-4" />,
                    },
                    {
                      label: g.subjectIds.length === 1 ? "subject" : "subjects",
                      value: g.subjectIds.length,
                      tone: "brand",
                      icon: <BookOpenIcon className="h-4 w-4" />,
                    },
                    { label: pupils === 1 ? "pupil" : "pupils", value: pupils, tone: "ok", icon: <UsersIcon className="h-4 w-4" /> },
                  ]}
                  actions={
                    branch.canEdit
                      ? [
                          {
                            id: "arm",
                            label: "Add arm",
                            ariaLabel: `Add an arm to ${g.name}`,
                            onClick: () => setEditing({ kind: "arm", classGroup: g, item: null }),
                          },
                          ...(liveArms.length === 0 || onlyArm
                            ? [
                                {
                                  id: "noarms",
                                  label: "Use without arms",
                                  ariaLabel: `Use ${g.name} without arms`,
                                  onClick: () => (onlyArm ? setConverting(g) : void switchToNoArms(g)),
                                },
                              ]
                            : []),
                          {
                            id: "subjects",
                            label: "Subjects",
                            ariaLabel: `Subjects of ${g.name}`,
                            onClick: () => setEditing({ kind: "offerings", classGroup: g }),
                          },
                          // Which categories of arm each subject is for (task 0162).
                          ...(g.subjectIds.length > 0 && liveCategories.length > 0
                            ? [
                                {
                                  id: "bycategory",
                                  label: "Subjects by category",
                                  ariaLabel: `Subjects by category for ${g.name}`,
                                  onClick: () => setSubjectCatsOf(g),
                                },
                              ]
                            : []),
                          // Which of them only some pupils take (task 0148).
                          ...(g.subjectIds.length > 0
                            ? [
                                {
                                  id: "optional",
                                  label: "Optional subjects",
                                  ariaLabel: `Optional subjects for ${g.name}`,
                                  onClick: () => setOptionalOf(g),
                                },
                              ]
                            : []),
                          // The class's own page (task 0139): its pupils, subject teachers and marks. One entry per arm.
                          ...liveArms.map((a, i) => ({
                            id: `open-arm-${i}`,
                            label: liveArms.length === 1 ? "Class page" : `Class page: ${armLabel(a) || "Whole class"}`,
                            ariaLabel: `Class page of ${classLabel(g.name, a)}`,
                            onClick: () => router.push(`/my-classes/${a.id}`),
                          })),
                          {
                            id: "days",
                            label: "School days",
                            ariaLabel: `School days of ${g.name}`,
                            onClick: () => setDaysOf(g),
                          },
                          {
                            id: "template",
                            label: "Result template",
                            ariaLabel: `Result template of ${g.name}`,
                            onClick: () => setTemplateOf(g),
                          },
                          {
                            id: "edit",
                            label: "Edit",
                            ariaLabel: `Rename ${g.name}`,
                            onClick: () => setEditing({ kind: "class", item: g }),
                          },
                          {
                            id: "archive",
                            label: "Archive",
                            ariaLabel: `Archive ${g.name}`,
                            variant: "ghost",
                            onClick: () => archive(`/api/v1/academics/class-groups/${g.id}`, true, g.name),
                          },
                          // Only offered while the class has no pupils; the server decides whether anything else is connected to it (task 0135).
                          ...(pupils === 0
                            ? [
                                {
                                  id: "delete",
                                  label: "Delete",
                                  ariaLabel: `Delete ${g.name}`,
                                  variant: "ghost" as const,
                                  onClick: () => (setDeleteError(null), setDeleting(g)),
                                },
                              ]
                            : []),
                        ]
                      : undefined
                  }
                  below={
                    shownArms.length > 0 ? (
                      <ul aria-label={`Arms of ${g.name}`} className="flex flex-wrap gap-2">
                        {shownArms.map((a) => {
                          const category = categoryOf(a.categoryId);
                          const tone = TONE[category ? toneOf(category.colour) : "info"];
                          const label = `${armLabel(a) || "Whole class"}${category ? ` · ${category.name}` : ""}${a.arabicText ? ` · ${a.arabicText}` : ""}${a.capacity ? ` · cap ${a.capacity}` : ""} · ${a.enrolments}`;
                          return (
                            <li key={a.id}>
                              {branch.canEdit ? (
                                <button
                                  type="button"
                                  onClick={() => setEditing({ kind: "arm", classGroup: g, item: a })}
                                  aria-label={`Edit arm ${armLabel(a) || "Whole class"} of ${g.name}`}
                                  className={`relative z-10 inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${tone.chip}`}
                                >
                                  {label}
                                  <PencilIcon aria-hidden="true" className={`h-3.5 w-3.5 ${tone.icon}`} />
                                </button>
                              ) : (
                                <span
                                  className={`inline-flex min-h-9 items-center rounded-full border px-4 text-sm font-medium ${tone.chip}`}
                                >
                                  {label}
                                </span>
                              )}
                              {/* The arm's class teacher (task 0114): shown to everyone, chosen here by an administrator. */}
                              <ClassTeacherLine
                                canEdit={branch.canEdit}
                                classGroup={g}
                                arm={a}
                                onChange={() => setEditing({ kind: "teacher", classGroup: g, arm: a })}
                              />
                              {branch.canEdit && !a.archivedAt && (
                                <SubjectTeachersButton
                                  label={classLabel(g.name, a)}
                                  onClick={() => setTeachersOf({ kind: "arm", id: a.id, label: classLabel(g.name, a) })}
                                />
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    ) : defaultArm ? (
                      // A class used without arms still has a class teacher (task 0134): kept on its hidden default arm, set from the class row.
                      <div className="flex flex-wrap items-center gap-x-4">
                        <ClassTeacherLine
                          canEdit={branch.canEdit}
                          classGroup={g}
                          arm={defaultArm}
                          onChange={() => setEditing({ kind: "teacher", classGroup: g, arm: defaultArm })}
                        />
                        {branch.canEdit && !defaultArm.archivedAt && (
                          <SubjectTeachersButton
                            label={g.name}
                            onClick={() => setTeachersOf({ kind: "arm", id: defaultArm.id, label: g.name })}
                          />
                        )}
                      </div>
                    ) : undefined
                  }
                >
                  <p className="text-fg-muted">
                    {names.length === 0 ? (
                      "No subjects set"
                    ) : (
                      <>
                        {names.slice(0, 6).join(", ")}
                        {names.length > 6 && <span className="text-fg-2"> and {names.length - 6} more</span>}
                      </>
                    )}
                  </p>
                  {templates.byClass[g.id] && (
                    <p className="mt-1 text-xs text-fg-muted">
                      Result template: {templates.byClass[g.id].name}
                      {templates.byClass[g.id].explicit ? "" : " (default)"}
                    </p>
                  )}
                </Item>
              );
            })}
          </Collection>
          <Pager
            page={classPage.page}
            pages={classPage.pages}
            onPage={setPage}
            label="Pages of classes"
            total={shownGroups.length}
            size={layout.size}
            sizes={layout.sizes}
            onSize={layout.setSize}
          />
          {branch.canEdit && (
            <ArchivedItems
              kind="classes"
              branchId={branchId}
              stamp={groups}
              onRestore={(item) => void archive(item.path, false, item.what)}
            />
          )}
        </section>
      ) : (
        <section aria-labelledby="subjects-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 id="subjects-heading" className="text-lg font-semibold tracking-tight text-fg">
                Subjects
              </h2>
              <InfoTip tip="academics.subjects" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {branch.canEdit && (
                <>
                  <Button variant="secondary" onClick={() => setBulk((b) => ({ open: true, key: b.key + 1 }))}>
                    Add many
                  </Button>
                  <Button variant="secondary" onClick={() => setCatalogOpen(true)}>
                    Add from catalogue
                  </Button>
                  <Button onClick={() => setEditing({ kind: "subject", item: null })}>New subject</Button>
                </>
              )}
            </div>
          </div>
          <ListToolbar
            searchValue={search}
            onSearch={(v) => (setSearch(v), setPage(1))}
            searchPlaceholder="Search subjects by name or code"
            activeCount={(gap === "" ? 0 : 1) + (tagFilter === "" ? 0 : 1)}
            onClear={clearFilters}
            trailing={
              <>
                {branch.canEdit && (
                  <ExportButton
                    kind="subjects"
                    branchId={branch.id}
                    branchName={branch.name}
                    shownCount={subjects === null ? null : shownSubjects.length}
                    shown={() => ({ ids: shownSubjects.map((x) => x.id) })}
                  />
                )}
                <ViewToggle view={layout.view} onChange={layout.setView} />
              </>
            }
          >
            <SelectField
              label="Used by"
              value={gap}
              onChange={(e) => (setGap(e.target.value), setPage(1))}
              options={[
                { value: "", label: "All subjects" },
                { value: "unused", label: "No class studies it" },
              ]}
            />
            <SelectField
              label="Tag"
              value={tagFilter}
              onChange={(e) => (setTagFilter(e.target.value), setPage(1))}
              options={[
                { value: "", label: "All tags" },
                ...[...new Set((subjects ?? []).flatMap((s) => s.tags ?? []))]
                  .sort((a, b) => a.localeCompare(b))
                  .map((t) => ({ value: t, label: t })),
              ]}
            />
          </ListToolbar>
          <p className="text-sm text-fg-muted" aria-live="polite">
            {subjects === null
              ? " "
              : `${shownSubjects.length} ${shownSubjects.length === 1 ? "subject" : "subjects"}${filtered ? " match" : ""}`}
          </p>
          <Collection
            label="Subjects"
            view={layout.view}
            state={subjects === null ? "loading" : subjects.length === 0 ? "empty" : shownSubjects.length === 0 ? "nomatch" : "ready"}
            emptyText="No subjects yet."
            noMatchText="No subject matches."
            onClear={clearFilters}
          >
            {subjectPage.rows.map((s) => {
              const classes = usedBy(s.id);
              return (
                <Item
                  key={s.id}
                  leading={
                    <ItemTile>
                      <BookOpenIcon className="h-5 w-5" />
                    </ItemTile>
                  }
                  name={s.name}
                  title={<Lead english={s.name} arabic={s.arabicText ?? s.catalogArabicText} branchId={branch.id} />}
                  onOpen={() =>
                    showClasses(
                      s.name,
                      false,
                      (groups ?? []).filter((g) => g.subjectIds.includes(s.id)),
                    )
                  }
                  openLabel={`Classes studying ${s.name}`}
                  subtitle={
                    s.code ||
                    s.arabicText ||
                    s.catalogArabicText ||
                    (branch.departments && s.department) ||
                    (s.tags && s.tags.length > 0) ? (
                      <>
                        <Second english={s.name} arabic={s.arabicText ?? s.catalogArabicText} branchId={branch.id} className="mr-2" />
                        {s.code && <span className="font-mono text-xs">{s.code}</span>}
                        {branch.departments && s.department && (
                          <span className={s.code ? "ml-2" : undefined}>Department: {s.department.name}</span>
                        )}
                        {s.tags && s.tags.length > 0 && (
                          <span className={s.code || (branch.departments && s.department) ? "ml-2" : undefined}>
                            <TagChips tags={s.tags} />
                          </span>
                        )}
                      </>
                    ) : undefined
                  }
                  facts={[
                    { label: "Studied by", value: classes === 0 ? "No class yet" : `${classes} ${classes === 1 ? "class" : "classes"}` },
                  ]}
                  below={
                    branch.canEdit ? (
                      <div className="flex flex-wrap items-center gap-x-4">
                        <AddToClassesButton label={s.name} onClick={() => setAddingTo({ id: s.id, name: s.name })} />
                        {classes > 0 && (
                          <SubjectTeachersButton
                            label={s.name}
                            onClick={() => setTeachersOf({ kind: "subject", id: s.id, label: s.name })}
                          />
                        )}
                      </div>
                    ) : undefined
                  }
                  actions={
                    branch.canEdit
                      ? [
                          {
                            id: "edit",
                            label: "Edit",
                            ariaLabel: `Edit ${s.name}`,
                            onClick: () => setEditing({ kind: "subject", item: s }),
                          },
                          {
                            id: "archive",
                            label: "Archive",
                            ariaLabel: `Archive ${s.name}`,
                            variant: "ghost",
                            onClick: () => archive(`/api/v1/academics/subjects/${s.id}`, true, s.name),
                          },
                          // Only while no class studies it; the server decides whether anything else is connected to it.
                          ...(classes === 0
                            ? [
                                {
                                  id: "delete",
                                  label: "Delete",
                                  ariaLabel: `Delete ${s.name}`,
                                  variant: "ghost" as const,
                                  onClick: () => askDeleteSubject(`/api/v1/academics/subjects/${s.id}`, s.name),
                                },
                              ]
                            : []),
                        ]
                      : undefined
                  }
                />
              );
            })}
          </Collection>
          <Pager
            page={subjectPage.page}
            pages={subjectPage.pages}
            onPage={setPage}
            label="Pages of subjects"
            total={shownSubjects.length}
            size={layout.size}
            sizes={layout.sizes}
            onSize={layout.setSize}
          />
          {branch.canEdit && (
            <ArchivedItems
              kind="subjects"
              branchId={branchId}
              stamp={subjects}
              onRestore={(item) => void archive(item.path, false, item.what)}
              onDelete={(item) => askDeleteSubject(item.path, item.what)}
              onShow={(item) => showClasses(item.what, true, item.classes ?? [])}
            />
          )}
        </section>
      )}

      {branch.canEdit && (
        <BulkImportDialog
          branchName={branch.name}
          branchChoices={branches.filter((b) => b.canEdit)}
          branchId={branchId}
          onBranchChange={(id) => {
            setNotice(null);
            clearFilters();
            onBranchChange(id);
          }}
          key={`${view}-${bulk.key}`}
          open={bulk.open}
          onClose={() => setBulk((b) => ({ ...b, open: false }))}
          entity={view === "classes" ? classEntity : subjectEntity}
          title={view === "classes" ? "Add classes in bulk" : "Add subjects in bulk"}
          description={
            view === "classes"
              ? `Into ${branch.name}. One row is one class, with its arms and the subjects it studies in one cell each (A, B, C). The subjects must already exist. Nothing is saved until you press Save.`
              : `Into ${branch.name}. Nothing is saved until you press Save.`
          }
          endpoint={view === "classes" ? "/api/v1/academics/class-groups/import" : "/api/v1/academics/subjects/import"}
          context={{ branchId }}
          noun={view === "classes" ? { one: "class", many: "classes" } : { one: "subject", many: "subjects" }}
          onSaved={async (count) => {
            const noun = view === "classes" ? (count === 1 ? "class" : "classes") : count === 1 ? "subject" : "subjects";
            setNotice({ variant: "success", text: `${count} ${noun} added.` });
            await load();
          }}
        />
      )}
      <SubjectTeachersDialog target={teachersOf} onClose={() => (setTeachersOf(null), void load())} />
      <AddToClassesDialog
        target={addingTo}
        classes={(groups ?? []).filter((g) => !g.archivedAt)}
        onClose={() => setAddingTo(null)}
        onAdded={(text) => {
          setAddingTo(null);
          setNotice({ variant: "success", text });
          void load();
        }}
      />
      {templateOf && (
        <ClassTemplateDialog
          key={templateOf.id}
          branchId={branchId}
          classGroup={templateOf}
          onClose={() => setTemplateOf(null)}
          onDone={async (text) => {
            setTemplateOf(null);
            setNotice({ variant: "success", text });
            await templates.reload();
          }}
        />
      )}
      <ClassSchoolDaysDialog
        target={daysOf}
        branchDays={school.days}
        onClose={() => setDaysOf(null)}
        onSaved={async (text) => {
          setDaysOf(null);
          setNotice({ variant: "success", text });
          await load();
        }}
      />
      <NameDialog
        open={editing?.kind === "class"}
        title={editing?.kind === "class" && editing.item ? `Edit ${editing.item.name}` : "New class"}
        label="Class name"
        initial={editing?.kind === "class" ? (editing.item?.name ?? "") : ""}
        toggle={
          editing?.kind === "class" && !editing.item ? { label: "This class has no arms", info: "classes.noArms" as const } : undefined
        }
        extra={{
          label: "Grade label (optional)",
          hint: "For example Grade 7 for JSS 1. Shown beside the class name on the report card.",
          maxLength: 30,
          initial: editing?.kind === "class" ? (editing.item?.gradeLabel ?? "") : "",
        }}
        arabic={{ initial: editing?.kind === "class" ? (editing.item?.arabicText ?? "") : "" }}
        choice={categoryChoice(editing?.kind === "class" && editing.item ? onlyHiddenArm(editing.item) : undefined)}
        submitLabel={editing?.kind === "class" && editing.item ? "Save" : "Create class"}
        onClose={() => setEditing(null)}
        onSubmit={async (name, gradeLabel, noArms, arabicText, chosen) => {
          const item = editing?.kind === "class" ? editing.item : null;
          // A class used without arms keeps its category on the one arm the screen does not show.
          const hidden = item ? onlyHiddenArm(item) : undefined;
          if (hidden && (hidden.categoryId ?? "") !== chosen) {
            const moved = await sendJson(`/api/v1/academics/arms/${hidden.id}`, "PATCH", { categoryId: chosen === "" ? null : chosen });
            if (!moved.ok) return moved;
          }
          const reply = item
            ? await sendJson(`/api/v1/academics/class-groups/${item.id}`, "PATCH", { name, gradeLabel: gradeLabel || null, arabicText })
            : await sendJson("/api/v1/academics/class-groups", "POST", {
                branchId,
                name,
                ...(gradeLabel ? { gradeLabel } : {}),
                ...(arabicText ? { arabicText } : {}),
                ...(noArms ? { withoutArms: true } : {}),
              });
          if (reply.ok) await done(`${name} ${item ? "saved" : "created"}.`);
          return reply;
        }}
      />
      <NameDialog
        open={editing?.kind === "arm"}
        title={
          editing?.kind === "arm" ? (editing.item ? `Edit arm ${editing.item.name}` : `Add an arm to ${editing.classGroup.name}`) : "Arm"
        }
        label="Arm name"
        initial={editing?.kind === "arm" ? (editing.item?.name ?? "") : ""}
        arabic={{ initial: editing?.kind === "arm" ? (editing.item?.arabicText ?? "") : "" }}
        choice={editing?.kind === "arm" ? categoryChoice(editing.item ?? {}) : undefined}
        submitLabel={editing?.kind === "arm" && editing.item ? "Save" : "Add arm"}
        // Archive takes a named arm out of use and can be undone under "Archived" (task 0139); the server refuses while pupils sit in it.
        onArchive={
          editing?.kind === "arm" && editing.item && !editing.item.isDefault && branch.canEdit
            ? (() => {
                const target = { id: editing.item.id, what: classLabel(editing.classGroup.name, editing.item) };
                return () => {
                  setEditing(null);
                  void archive(`/api/v1/academics/arms/${target.id}`, true, target.what);
                };
              })()
            : undefined
        }
        // Delete is offered for an arm with no pupils; the server decides whether anything else is connected to it (task 0136).
        onDelete={
          editing?.kind === "arm" && editing.item && editing.item.enrolments === 0 && branch.canEdit
            ? (() => {
                const target = { classGroup: editing.classGroup, arm: editing.item };
                return () => {
                  setArmDeleteError(null);
                  setDeletingArm(target);
                  setEditing(null);
                };
              })()
            : undefined
        }
        onClose={() => setEditing(null)}
        onSubmit={async (name, _extra, _toggled, arabicText, chosen) => {
          if (editing?.kind !== "arm") return null;
          const reply = editing.item
            ? await sendJson(`/api/v1/academics/arms/${editing.item.id}`, "PATCH", {
                name,
                arabicText,
                ...((editing.item.categoryId ?? "") !== chosen ? { categoryId: chosen === "" ? null : chosen } : {}),
              })
            : await sendJson("/api/v1/academics/arms", "POST", {
                classGroupId: editing.classGroup.id,
                name,
                ...(arabicText ? { arabicText } : {}),
                ...(chosen ? { categoryId: chosen } : {}),
              });
          if (reply.ok) await done(`Arm ${name} ${editing.item ? "saved" : "added"}.`);
          return reply;
        }}
      />
      <NameDialog
        open={editing?.kind === "subject"}
        title={editing?.kind === "subject" && editing.item ? `Edit ${editing.item.name}` : "New subject"}
        label="Subject name"
        initial={editing?.kind === "subject" ? (editing.item?.name ?? "") : ""}
        arabic={{
          initial: editing?.kind === "subject" ? (editing.item?.arabicText ?? "") : "",
          placeholder: editing?.kind === "subject" ? (editing.item?.catalogArabicText ?? undefined) : undefined,
        }}
        submitLabel={editing?.kind === "subject" && editing.item ? "Save" : "Create subject"}
        onClose={() => setEditing(null)}
        onSubmit={async (name, _extra, _toggled, arabicText) => {
          const item = editing?.kind === "subject" ? editing.item : null;
          const reply = item
            ? await sendJson(`/api/v1/academics/subjects/${item.id}`, "PATCH", { name, arabicText })
            : await sendJson("/api/v1/academics/subjects", "POST", { branchId, name, ...(arabicText ? { arabicText } : {}) });
          if (reply.ok) await done(`${name} ${item ? "saved" : "created"}.`);
          return reply;
        }}
      />
      <AddFromCatalogDialog
        key={`catalog-${branchId}-${catalogOpen}`}
        open={catalogOpen}
        branchId={branchId}
        branchName={branch.name}
        onClose={() => setCatalogOpen(false)}
        onDone={async (text) => {
          setCatalogOpen(false);
          setNotice({ variant: "success", text });
          await load();
        }}
      />
      <Dialog
        open={converting !== null}
        onClose={() => setConverting(null)}
        title={converting ? `Use ${converting.name} without arms?` : "Use without arms"}
        description={
          converting
            ? `${converting.name} has one arm, ${armLabel(converting.arms.find((a) => !a.archivedAt)) || "its arm"}. Its pupils, marks, register and class teacher stay exactly where they are; the arm's name stops being shown and the class works as one group. You can add arms again later.`
            : undefined
        }
      >
        <div className="flex flex-col-reverse gap-3 pt-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setConverting(null)}>
            Cancel
          </Button>
          <Button onClick={() => void confirmConvert()}>Use without arms</Button>
        </div>
      </Dialog>
      <SubjectClassesDialog target={classesOf} canOpen={branch.canEdit} onClose={() => setClassesOf(null)} />
      <Dialog
        open={deletingSubject !== null}
        onClose={() => (subjectDeletePending ? undefined : setDeletingSubject(null))}
        title={deletingSubject ? `Delete ${deletingSubject.what}?` : "Delete subject"}
        description="This removes the subject for good. It only works while no class studies it and nothing is recorded under it (marks, teachers, timetable, assignments). To keep a subject but stop using it, archive it instead."
      >
        {subjectDeleteError && <Alert variant="error">{subjectDeleteError}</Alert>}
        <div className="flex flex-col-reverse gap-3 pt-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setDeletingSubject(null)} disabled={subjectDeletePending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => void confirmDeleteSubject()}
            loading={subjectDeletePending}
            aria-label={deletingSubject ? `Delete ${deletingSubject.what} for good` : "Delete"}
          >
            {subjectDeletePending ? "Deleting…" : "Delete for good"}
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={deletingArm !== null}
        onClose={() => (armDeletePending ? undefined : setDeletingArm(null))}
        title={deletingArm ? `Delete ${armLabel(deletingArm.arm) || "this arm"} of ${deletingArm.classGroup.name}?` : "Delete arm"}
        description="This removes the arm for good, with its class teacher. It only works while nothing is connected to it (no pupils, marks, register or timetable)."
      >
        {armDeleteError && <Alert variant="error">{armDeleteError}</Alert>}
        <div className="flex flex-col-reverse gap-3 pt-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setDeletingArm(null)} disabled={armDeletePending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => void confirmDeleteArm()}
            loading={armDeletePending}
            aria-label={deletingArm ? `Delete ${classLabel(deletingArm.classGroup.name, deletingArm.arm)} for good` : "Delete"}
          >
            {armDeletePending ? "Deleting…" : "Delete for good"}
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={deleting !== null}
        onClose={() => (deletePending ? undefined : setDeleting(null))}
        title={deleting ? `Delete ${deleting.name}?` : "Delete class"}
        description="This removes the class for good, with its arms and its subject list. It only works while nothing is connected to it (no pupils, marks, register or timetable). To keep a class but stop using it, archive it instead."
      >
        {deleteError && <Alert variant="error">{deleteError}</Alert>}
        <div className="flex flex-col-reverse gap-3 pt-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setDeleting(null)} disabled={deletePending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => void confirmDelete()}
            loading={deletePending}
            aria-label={deleting ? `Delete ${deleting.name} for good` : "Delete"}
          >
            {deletePending ? "Deleting…" : "Delete for good"}
          </Button>
        </div>
      </Dialog>
      <ClassTeacherDialog
        key={editing?.kind === "teacher" ? editing.arm.id : "no-arm"}
        branchId={branchId}
        target={editing?.kind === "teacher" ? { classGroup: editing.classGroup, arm: editing.arm } : null}
        onClose={() => setEditing(null)}
        onDone={(text) => done(text)}
      />
      <OptionalSubjectsDialog classGroup={optionalOf} onClose={() => setOptionalOf(null)} />
      <CategoriesDialog
        open={categoriesOpen}
        branchId={branchId}
        canEdit={branch.canEdit}
        onClose={() => setCategoriesOpen(false)}
        onChanged={() => void load()}
      />
      <SubjectCategoriesDialog
        classGroup={
          subjectCatsOf ? { id: subjectCatsOf.id, name: subjectCatsOf.name, subjectRules: subjectCatsOf.subjectRules ?? [] } : null
        }
        others={(groups ?? [])
          .filter((g) => !g.archivedAt && g.id !== subjectCatsOf?.id)
          .map((g) => ({ id: g.id, name: g.name, subjectRules: g.subjectRules ?? [] }))}
        subjects={(subjects ?? []).map((s) => ({ id: s.id, name: s.name }))}
        categories={categories}
        onClose={() => setSubjectCatsOf(null)}
        onChanged={() => void load()}
      />
      <OfferingsDialog
        key={editing?.kind === "offerings" ? editing.classGroup.id : "none"}
        classGroup={editing?.kind === "offerings" ? editing.classGroup : null}
        subjects={subjects ?? []}
        onClose={() => setEditing(null)}
        onDone={(name) => done(`Subjects of ${name} saved.`)}
      />
    </div>
  );
}

type Extra = { label: string; hint?: string; maxLength: number; initial: string };
type Arabic = { initial: string; placeholder?: string };
type Choice = { label: string; initial: string; options: { value: string; label: string }[] };

function NameDialog({
  open,
  title,
  label,
  initial,
  extra,
  toggle,
  arabic,
  choice,
  onDelete,
  onArchive,
  submitLabel,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  label: string;
  initial: string;
  /// A second optional text field (the class's grade label, task 0123); its text is the second argument of `onSubmit`.
  extra?: Extra;
  /// An on/off switch under the fields (the new class's "no arms", task 0135); its state is the third argument of `onSubmit`.
  toggle?: { label: string; info?: InfoTipKey };
  /// A "Delete" button beside Cancel (an arm with nothing connected, task 0136); it hands over to the caller's own confirmation.
  onDelete?: () => void;
  onArchive?: () => void;
  submitLabel: string;
  onClose: () => void;
  /// The optional Arabic name (task 0138), under the name; its text is the fourth argument of `onSubmit` ("" = none).
  arabic?: Arabic;
  /// A choice under the fields (the arm's category, task 0162); the chosen value is the fifth argument of `onSubmit` ("" = none).
  choice?: Choice;
  onSubmit: (name: string, extra: string, toggled: boolean, arabicText: string, chosen: string) => Promise<Reply | null>;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {open && (
        <NameForm
          key={`${title}|${initial}|${extra?.initial ?? ""}|${arabic?.initial ?? ""}|${choice?.initial ?? ""}`}
          label={label}
          initial={initial}
          extra={extra}
          toggle={toggle}
          arabic={arabic}
          choice={choice}
          onDelete={onDelete}
          onArchive={onArchive}
          submitLabel={submitLabel}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      )}
    </Dialog>
  );
}

function NameForm({
  label,
  initial,
  extra,
  toggle,
  arabic,
  choice,
  onDelete,
  onArchive,
  submitLabel,
  onClose,
  onSubmit,
}: {
  label: string;
  initial: string;
  extra?: Extra;
  toggle?: { label: string; info?: InfoTipKey };
  onDelete?: () => void;
  onArchive?: () => void;
  submitLabel: string;
  onClose: () => void;
  arabic?: Arabic;
  choice?: Choice;
  onSubmit: (name: string, extra: string, toggled: boolean, arabicText: string, chosen: string) => Promise<Reply | null>;
}) {
  const [chosen, setChosen] = useState(choice?.initial ?? "");
  const [toggled, setToggled] = useState(false);
  const [arabicName, setArabicName] = useState(arabic?.initial ?? "");
  const [arabicProblem, setArabicProblem] = useState<string | null>(null);
  const [name, setName] = useState(initial);
  const [second, setSecond] = useState(extra?.initial ?? "");
  const [secondProblem, setSecondProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const trimmed = name.trim();
    if (!trimmed) return setProblem("Give a name.");
    setProblem(null);
    setPending(true);
    setSecondProblem(null);
    setArabicProblem(null);
    const reply = await onSubmit(trimmed, second.trim(), toggled, arabicName.trim(), chosen);
    setPending(false);
    if (reply && !reply.ok) {
      setSecondProblem(problemFor(reply, "gradeLabel") ?? null);
      setArabicProblem(problemFor(reply, "arabicText") ?? null);
      const onAField = problemFor(reply, "gradeLabel") || problemFor(reply, "arabicText");
      setProblem(problemFor(reply, "name") ?? (onAField ? null : say(reply, "That didn't work.")));
    }
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField
        label={label}
        name="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={problem}
        maxLength={60}
        disabled={pending}
        autoComplete="off"
      />
      {arabic && (
        <ArabicTextField
          value={arabicName}
          onChange={setArabicName}
          placeholder={arabic.placeholder}
          error={arabicProblem}
          disabled={pending}
        />
      )}
      {extra && (
        <TextField
          label={extra.label}
          name="gradeLabel"
          value={second}
          onChange={(e) => setSecond(e.target.value)}
          hint={extra.hint}
          error={secondProblem}
          maxLength={extra.maxLength}
          disabled={pending}
          autoComplete="off"
        />
      )}
      {choice && (
        <SelectField
          label={choice.label}
          value={chosen}
          onChange={(e) => setChosen(e.target.value)}
          options={choice.options}
          disabled={pending}
        />
      )}
      {toggle && (
        <div className="flex items-center gap-1">
          <SwitchField label={toggle.label} checked={toggled} onChange={(e) => setToggled(e.target.checked)} disabled={pending} />
          {toggle.info && <InfoTip tip={toggle.info} />}
        </div>
      )}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        {onArchive && (
          <Button variant="secondary" onClick={onArchive} disabled={pending} className={onDelete ? undefined : "sm:mr-auto"}>
            Archive arm
          </Button>
        )}
        {onDelete && (
          <Button variant="danger" onClick={onDelete} disabled={pending} className="sm:mr-auto">
            Delete
          </Button>
        )}
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" loading={pending}>
          {pending ? "Working…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}

function OfferingsDialog({
  classGroup,
  subjects,
  onClose,
  onDone,
}: {
  classGroup: ClassGroup | null;
  subjects: Subject[];
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const [chosen, setChosen] = useState<string[]>(classGroup?.subjectIds ?? []);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const subjectNameOf = (id: string) => subjects.find((x) => x.id === id)?.name ?? "";
  // The search only narrows what is shown: what is ticked stays ticked.
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const shown = wanted
    ? subjects.filter((s) => [s.name, s.code, s.arabicText ?? s.catalogArabicText].some((v) => v?.toLowerCase().includes(wanted)))
    : subjects;
  // The class's own subjects come first, so they are easy to untick; the rest follow. Fixed for as long as the window is open (it is keyed by class), so nothing moves under a finger.
  const [onClass] = useState(() => new Set(classGroup?.subjectIds ?? []));
  const sections = (
    onClass.size === 0
      ? [{ legend: "This class studies", items: shown }]
      : [
          { legend: "This class studies", items: shown.filter((s) => onClass.has(s.id)) },
          { legend: "Other subjects", items: shown.filter((s) => !onClass.has(s.id)) },
        ]
  ).filter((section) => section.items.length > 0);
  // A click outside closes the window only while nothing has been changed, so a stray tap never throws ticks away.
  const untouched = JSON.stringify(chosen) === JSON.stringify(classGroup?.subjectIds ?? []);
  // The order of this list is the order the report card prints the class's subjects in (task 0126).
  const move = (index: number, by: -1 | 1) =>
    setChosen((all) => {
      const next = [...all];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!classGroup || pending) return;
    setProblem(null);
    setPending(true);
    const reply = await sendJson(`/api/v1/academics/class-groups/${classGroup.id}/subjects`, "PUT", { subjectIds: chosen });
    setPending(false);
    if (reply.ok) onDone(classGroup.name);
    else setProblem(say(reply, "That didn't work."));
  }
  return (
    <Dialog
      open={classGroup !== null}
      onClose={onClose}
      title={classGroup ? `Subjects of ${classGroup.name}` : "Subjects"}
      closeOnOutside={untouched && !pending}
      toolbar={
        subjects.length > 0 ? (
          <TextField
            label="Find a subject"
            hideLabel
            type="search"
            placeholder="Find a subject"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-no-initial-focus
          />
        ) : undefined
      }
    >
      {classGroup && (
        <form onSubmit={submit} noValidate className="space-y-3">
          {subjects.length === 0 ? (
            <p className="text-sm text-fg-muted">Add subjects first, then choose which this class studies.</p>
          ) : (
            <>
              {shown.length === 0 && (
                <p role="status" className="py-2 text-sm text-fg-muted">
                  No subject matches “{query.trim()}”.
                </p>
              )}
              {sections.map((section) => (
                <fieldset key={section.legend} className="space-y-1">
                  <legend className="text-xs font-semibold tracking-wide text-fg-2 uppercase">{section.legend}</legend>
                  {section.items.map((s) => (
                    <CheckboxField
                      key={s.id}
                      label={s.name}
                      checked={chosen.includes(s.id)}
                      onChange={(e) => setChosen((all) => (e.target.checked ? [...all, s.id] : all.filter((x) => x !== s.id)))}
                      disabled={pending}
                    />
                  ))}
                </fieldset>
              ))}
            </>
          )}
          {chosen.length > 1 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold tracking-wide text-fg-2 uppercase">Order on the report card</p>
              <ol aria-label="Order on the report card" className="divide-y divide-line rounded-xl border border-line">
                {chosen.map((id, i) => (
                  <li key={id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                    <span className="min-w-0 break-words">
                      {i + 1}. {subjectNameOf(id)}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={pending || i === 0}
                        aria-label={`Move ${subjectNameOf(id)} up`}
                        onClick={() => move(i, -1)}
                      >
                        Up
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={pending || i === chosen.length - 1}
                        aria-label={`Move ${subjectNameOf(id)} down`}
                        onClick={() => move(i, 1)}
                      >
                        Down
                      </Button>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {problem && <Alert variant="error">{problem}</Alert>}
          <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {pending ? "Working…" : "Save subjects"}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

type StaffChoice = {
  id: string;
  title: string | null;
  firstName: string;
  lastName: string;
  category: "TEACHING" | "NON_TEACHING";
  archived: boolean;
  isDraft: boolean;
  standing: string;
};

/// "Add to classes" under a subject's row (task 0179).
function AddToClassesButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Add ${label} to classes`}
      className="relative z-10 inline-flex min-h-11 items-center gap-1.5 rounded-lg text-xs font-semibold text-brand-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <PlusIcon aria-hidden="true" className="h-3.5 w-3.5" />
      Add to classes
    </button>
  );
}

/// Opens "Subject teachers" for one arm (task 0139), beside its class teacher.
function SubjectTeachersButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Subject teachers of ${label}`}
      className="relative z-10 inline-flex min-h-11 items-center gap-1.5 rounded-lg text-xs font-semibold text-brand-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <BookOpenIcon aria-hidden="true" className="h-3.5 w-3.5" />
      Subject teachers
    </button>
  );
}

/// An arm's class teacher on the Classes tab (task 0114): shown to everyone, chosen by an administrator. For a class used without arms (task 0134) it is the class's own teacher, kept on the hidden default arm.
function ClassTeacherLine({
  canEdit,
  classGroup,
  arm,
  onChange,
}: {
  canEdit: boolean;
  classGroup: ClassGroup;
  arm: Arm;
  onChange: () => void;
}) {
  const names = arm.classTeachers.map((t) => t.name).join(", ");
  if (!canEdit)
    return names ? (
      <p className="mt-1 flex items-center gap-1.5 px-2 text-xs text-fg-muted">
        <UserIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        {names}
      </p>
    ) : null;
  return (
    <button
      type="button"
      onClick={onChange}
      aria-label={`Class teacher${arm.classTeachers.length > 1 ? "s" : ""} of ${classLabel(classGroup.name, arm)}: ${names || "none yet"}. Change`}
      className="relative z-10 mt-1 flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-left text-xs text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <UserIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {names || "Set class teacher"}
    </button>
  );
}

/// Choose an arm's class teachers (task 0114; several since task 0152): live members of staff of the branch, teaching staff first, and which of them signs the report cards. The API checks
/// again (an administrator of the branch, live records of it).
function ClassTeacherDialog({
  branchId,
  target,
  onClose,
  onDone,
}: {
  branchId: string;
  target: { classGroup: ClassGroup; arm: Arm } | null;
  onClose: () => void;
  onDone: (text: string) => Promise<void>;
}) {
  const [staff, setStaff] = useState<StaffChoice[] | null>(null);
  const [chosen, setChosen] = useState<string[]>(() => target?.arm.classTeachers.map((t) => t.id) ?? []);
  const [signer, setSigner] = useState(target?.arm.classTeacher?.id ?? "");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!target) return;
    let live = true;
    void getJson(`/api/v1/staff?branchId=${encodeURIComponent(branchId)}`).then((reply) => {
      if (!live) return;
      if (!reply.ok) return setError(say(reply, "Couldn't load the staff."));
      const rows = (reply.data!.staff as StaffChoice[]).filter((p) => !p.archived && !p.isDraft && p.standing === "ACTIVE");
      rows.sort((a, b) => (a.category === b.category ? 0 : a.category === "TEACHING" ? -1 : 1));
      setStaff(rows);
    });
    return () => {
      live = false;
    };
  }, [branchId, target]);
  if (!target) return null;
  const where = classLabel(target.classGroup.name, target.arm);
  const nameOf = (p: StaffChoice) => `${p.title ? `${p.title} ` : ""}${p.firstName} ${p.lastName}`;
  // Only people who can still be chosen are sent: someone who has since been archived drops off when this is saved.
  const picked = (staff ?? []).filter((p) => chosen.includes(p.id));
  const signing = picked.some((p) => p.id === signer) ? signer : "";
  const shown = (staff ?? []).filter((p) => nameOf(p).toLowerCase().includes(find.trim().toLowerCase()));

  function toggle(id: string, on: boolean) {
    setChosen((all) => (on ? [...all, id] : all.filter((x) => x !== id)));
    // The first class teacher chosen signs the report cards until someone else is picked for it.
    if (on && picked.length === 0) setSigner(id);
  }

  async function save() {
    setBusy(true);
    setError(null);
    const reply = await sendJson(`/api/v1/academics/arms/${target!.arm.id}/class-teachers`, "PUT", {
      branchId,
      staffRecordIds: picked.map((p) => p.id),
      signerStaffRecordId: signing || null,
    });
    setBusy(false);
    if (!reply.ok) return setError(say(reply, "That didn't work."));
    await onDone(
      picked.length === 0
        ? `${where} has no class teacher now.`
        : picked.length === 1
          ? `${picked[0].firstName} ${picked[0].lastName} is the class teacher of ${where}.`
          : `${where} has ${picked.length} class teachers.`,
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Class teachers of ${where}`}
      description={`Every class teacher can take the register, see the pupils and do what class teachers may for this ${target.arm.isDefault ? "class" : "arm"}.`}
    >
      <div className="mt-4 space-y-4">
        {staff === null && !error ? (
          <p className="text-sm text-fg-muted">Loading the staff…</p>
        ) : (
          <>
            {(staff?.length ?? 0) > 8 && (
              <TextField
                label="Find a member of staff"
                type="search"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                autoComplete="off"
              />
            )}
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-sm font-semibold text-fg">Class teachers</legend>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-line px-3">
                {shown.length === 0 && <p className="py-3 text-sm text-fg-muted">Nobody matches.</p>}
                {shown.map((p) => (
                  <CheckboxField
                    key={p.id}
                    label={`${nameOf(p)}${p.category === "NON_TEACHING" ? " (non-teaching)" : ""}`}
                    checked={chosen.includes(p.id)}
                    disabled={busy}
                    onChange={(e) => toggle(p.id, e.target.checked)}
                  />
                ))}
              </div>
            </fieldset>
            <SelectField
              label="Signs the report cards"
              value={signing}
              onChange={(e) => setSigner(e.target.value)}
              disabled={busy || picked.length === 0}
              options={[{ value: "", label: "Nobody" }, ...picked.map((p) => ({ value: p.id, label: nameOf(p) }))]}
            />
          </>
        )}
        {error && <Alert variant="error">{error}</Alert>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()} disabled={staff === null}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
