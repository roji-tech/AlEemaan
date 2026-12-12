import { prisma } from "@/lib/db";
import { earlierLooks, readLook, type EarlierLook, type Look } from "@/lib/results/template-looks-rules";

// Earlier looks of a result template (task 0184), read from the audit log. Read only: going back to a look is an ordinary change of the template (PATCH), with its approval rules.

const LOOK_CHANGES = "RESULT_TEMPLATE_UPDATED";
const SCAN = 200;

/// The template's present look and the looks it had before, newest first. Null when the template is not in the branch.
export async function looksOfTemplate(branchId: string, templateId: string): Promise<{ current: Look; earlier: EarlierLook[] } | null> {
  const template = await prisma.resultTemplate.findFirst({
    where: { id: templateId, branchId },
    select: { layoutCode: true, layoutOptions: true },
  });
  if (!template) return null;
  const current = readLook({ layoutCode: template.layoutCode, layoutOptions: template.layoutOptions }) ?? { layoutCode: null, options: {} };
  const rows = await prisma.auditLog.findMany({
    where: { targetType: "ResultTemplate", targetId: templateId, action: LOOK_CHANGES },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: SCAN,
    select: { actorUserId: true, createdAt: true, beforeValue: true, afterValue: true },
  });
  const actors = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.actorUserId))] } },
    select: { id: true, name: true },
  });
  const names = new Map(actors.map((a) => [a.id, a.name?.trim() || "An administrator"]));
  return {
    current,
    earlier: earlierLooks(
      current,
      rows.map((r) => ({
        at: r.createdAt,
        by: names.get(r.actorUserId) ?? "An administrator",
        before: r.beforeValue,
        after: r.afterValue,
      })),
    ),
  };
}
