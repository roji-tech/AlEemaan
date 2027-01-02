import type { AuditLog, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { cursorMeta, type Cursor } from "@/lib/api/pagination";
import { actionLabel, dayRange, FAMILY_ACTOR, FAMILY_ACTOR_NAME, GONE_ACTOR_NAME, redact } from "./rules";

// Reading the activity log (task 0197). Superadmins only (the route's rule): a row carries no branch, and working one out for every kind of target is where a leak would come
// from. Nothing is written. Question-bank and mark history have their own screens.

export type ActivityFilters = { action?: string; actor?: string; from?: string; to?: string };

export type ActivityItem = {
  id: string;
  at: string;
  action: string;
  label: string;
  actor: { name: string; email: string | null };
  target: { type: string; id: string; name: string | null };
  before: unknown;
  after: unknown;
  reason: string | null;
};

/// The people a typed name or e-mail means. All of them: a cut list would answer "nothing" for someone who is there.
async function actorIds(text: string): Promise<string[]> {
  const contains = { contains: text, mode: "insensitive" as const };
  const users = await prisma.user.findMany({ where: { OR: [{ name: contains }, { email: contains }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  if (FAMILY_ACTOR_NAME.toLowerCase().includes(text.toLowerCase())) ids.push(FAMILY_ACTOR);
  return ids;
}

const full = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

/// A readable name for what each row is about, looked up once for each kind. A kind not listed here, or a record that is gone, has no name.
async function targetNames(rows: AuditLog[]): Promise<Map<string, string>> {
  const idsOf = (type: string) => [...new Set(rows.filter((r) => r.targetType === type).map((r) => r.targetId))];
  const names = new Map<string, string>();
  const named = async (type: string, find: (ids: string[]) => Promise<{ id: string; name: string | null }[]>) => {
    const ids = idsOf(type);
    if (ids.length === 0) return;
    for (const row of await find(ids)) if (row.name) names.set(`${type}:${row.id}`, row.name);
  };
  const in_ = (ids: string[]) => ({ id: { in: ids } });
  await Promise.all([
    named("User", async (ids) =>
      (await prisma.user.findMany({ where: in_(ids), select: { id: true, name: true, email: true } })).map((u) => ({
        id: u.id,
        name: u.name ?? u.email,
      })),
    ),
    named("Membership", async (ids) =>
      (await prisma.membership.findMany({ where: in_(ids), select: { id: true, user: { select: { name: true, email: true } } } })).map(
        (m) => ({ id: m.id, name: m.user.name ?? m.user.email }),
      ),
    ),
    named("StudentRecord", async (ids) =>
      (await prisma.studentRecord.findMany({ where: in_(ids), select: { id: true, firstName: true, lastName: true } })).map((s) => ({
        id: s.id,
        name: full(s),
      })),
    ),
    named("StaffRecord", async (ids) =>
      (await prisma.staffRecord.findMany({ where: in_(ids), select: { id: true, firstName: true, lastName: true } })).map((s) => ({
        id: s.id,
        name: full(s),
      })),
    ),
    named("Branch", (ids) => prisma.branch.findMany({ where: in_(ids), select: { id: true, name: true } })),
    named("Guardian", (ids) => prisma.guardian.findMany({ where: in_(ids), select: { id: true, name: true } })),
    named("Subject", (ids) => prisma.subject.findMany({ where: in_(ids), select: { id: true, name: true } })),
  ]);
  return names;
}

export async function listActivity(filters: ActivityFilters, page: { limit: number; take: number; after: Cursor | null }) {
  const where: Prisma.AuditLogWhereInput[] = [];
  if (filters.action) where.push({ action: filters.action });
  if (filters.actor) where.push({ actorUserId: { in: await actorIds(filters.actor) } });
  const range = dayRange(filters.from, filters.to);
  if (range) where.push({ createdAt: range });
  if (page.after) {
    const { createdAt, id } = page.after;
    where.push({ OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] });
  }

  const rows = await prisma.auditLog.findMany({
    where: { AND: where },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: page.take,
  });
  const { items, meta } = cursorMeta(rows, page.limit);

  const [people, names] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: [...new Set(items.map((r) => r.actorUserId))] } },
      select: { id: true, name: true, email: true },
    }),
    targetNames(items),
  ]);
  const actors = new Map(people.map((p) => [p.id, { name: p.name ?? p.email ?? GONE_ACTOR_NAME, email: p.email }]));

  const entries: ActivityItem[] = items.map((r) => ({
    id: r.id,
    at: r.createdAt.toISOString(),
    action: r.action,
    label: actionLabel(r.action),
    actor:
      r.actorUserId === FAMILY_ACTOR
        ? { name: FAMILY_ACTOR_NAME, email: null }
        : (actors.get(r.actorUserId) ?? { name: GONE_ACTOR_NAME, email: null }),
    target: { type: r.targetType, id: r.targetId, name: names.get(`${r.targetType}:${r.targetId}`) ?? null },
    before: redact(r.beforeValue) ?? null,
    after: redact(r.afterValue) ?? null,
    reason: r.reason,
  }));

  // The kinds of action there are, for the filter: asked for with the first page only.
  const actions = page.after
    ? undefined
    : (await prisma.auditLog.groupBy({ by: ["action"], orderBy: { action: "asc" } })).map((a) => ({
        action: a.action,
        label: actionLabel(a.action),
      }));

  return { items: entries, actions, meta };
}
