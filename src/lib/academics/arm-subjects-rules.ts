// The rule of which class subjects an arm studies (task 0162), with no database in it, so a screen asks the same question the server answers: a class subject with no categories is for every
// arm, required or optional as the offering says; one with categories is for the arms of those categories only, required or optional as each link says.

export type OfferingRule = { isOptional: boolean; categories: { categoryId: string; isOptional: boolean }[] };
export type SubjectRule = OfferingRule & { subjectId: string };

/// How an arm of this category takes the subject; null = it does not study it.
export function offeredTo(offering: OfferingRule, categoryId: string | null): { optional: boolean } | null {
  if (offering.categories.length === 0) return { optional: offering.isOptional };
  const own = offering.categories.find((c) => c.categoryId === categoryId);
  return own ? { optional: own.isOptional } : null;
}

/// Of a class's subjects, those an arm of this category studies, in the order given. A subject with no rule is kept: it is for every arm.
export function studiedByArm(
  subjectIds: readonly string[],
  rules: readonly SubjectRule[] | undefined,
  categoryId: string | null | undefined,
): string[] {
  const byId = new Map((rules ?? []).map((r) => [r.subjectId, r]));
  return subjectIds.filter((id) => {
    const rule = byId.get(id);
    return !rule || offeredTo(rule, categoryId ?? null) !== null;
  });
}
