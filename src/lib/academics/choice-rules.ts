// The counting and copying behind the pupil chooser (task 0162). Pure, so the window and the tests share them. Nothing here saves anything: the window collects the ticks and the API decides.

export type CategoryLimits = { name: string; min: number | null; max: number | null };

export const choiceKey = (studentId: string, subjectId: string) => `${studentId}|${subjectId}`;

/// What to say when a pupil's number of subjects is outside their category's fewest and most; null when it is within them or there is no limit. A warning, never a refusal.
export function limitWarning(count: number, category: CategoryLimits | null): string | null {
  if (!category) return null;
  if (category.min !== null && count < category.min) return `fewer than ${category.min} for ${category.name}`;
  if (category.max !== null && count > category.max) return `more than ${category.max} for ${category.name}`;
  return null;
}

/// Gives the other pupils the same optional subjects as one pupil. A saved choice that unpublished marks hold stays, whatever the other pupil takes.
export function copyChoices(
  chosen: ReadonlySet<string>,
  sourceId: string,
  targets: readonly { id: string; held: readonly string[]; chosen: readonly string[] }[],
  subjectIds: readonly string[],
): Set<string> {
  const next = new Set(chosen);
  for (const target of targets) {
    if (target.id === sourceId) continue;
    for (const subjectId of subjectIds) {
      const mine = choiceKey(target.id, subjectId);
      if (chosen.has(choiceKey(sourceId, subjectId))) next.add(mine);
      else if (!(target.held.includes(subjectId) && target.chosen.includes(subjectId))) next.delete(mine);
    }
  }
  return next;
}

/// Ticks what each pupil chose in their last session. It only adds.
export function addPrevious(chosen: ReadonlySet<string>, pupils: readonly { id: string; previous: readonly string[] }[]): Set<string> {
  const next = new Set(chosen);
  for (const p of pupils) for (const subjectId of p.previous) next.add(choiceKey(p.id, subjectId));
  return next;
}
