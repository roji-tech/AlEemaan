import { prisma } from "@/lib/db";
import { canAdminister, resolveBranchRole } from "@/lib/auth/branch-access";
import { pupilRestriction } from "@/lib/students/visibility";

/// What a reader of coursework may see. Found by the browser security run (2026-10-19): the read routes answered a STUDENT or PARENT membership exactly as they
/// answer a teacher, so a pupil's session received every quiz's `correctAnswer`, draft work, and every classmate's submission (with names). Staff of the branch keep
/// the full view; anyone else gets published items only, with the answer key and other pupils' work removed.
export const isBranchStaff = async (userId: string, branchId: string): Promise<boolean> =>
  (await resolveBranchRole(userId, branchId)) !== null;

type WithQuestions = { questions?: { correctAnswer?: string }[]; attempts?: unknown };

/// A copy of a question with its answer key taken off.
const withoutAnswer = <Q extends { correctAnswer?: string }>(question: Q): Q => {
  const copy = { ...question };
  delete copy.correctAnswer;
  return copy;
};

export function hideAnswerKey<T extends WithQuestions>(quiz: T): T {
  return {
    ...quiz,
    ...(quiz.questions ? { questions: quiz.questions.map((q) => withoutAnswer(q)) } : {}),
    ...("attempts" in quiz ? { attempts: [] } : {}),
  };
}

export function hideSubmissions<T extends { submissions?: unknown }>(assignment: T): T {
  return "submissions" in assignment ? { ...assignment, submissions: [] } : assignment;
}

/// How many pupils have handed an assignment in is the teacher's to see (task 0069): the list sent `_count.submissions` to everyone, so a pupil's or a guardian's session learned how many
/// classmates had handed in.
export function hideSubmissionCount<T extends { _count?: unknown }>(assignment: T): T {
  const copy = { ...assignment };
  delete copy._count;
  return copy;
}

/// Hand-ins and quiz attempts name pupils (task 0139). An administrator of the branch and whoever set the work see them all; other staff see those of the pupils they may read
/// (`pupilRestriction`: their own classes, or every pupil while the branch allows it). `hidden` says how many were left out, so a screen never shows a short list as the whole one.
export async function handInsFor<T extends { studentId: string }>(
  userId: string,
  branchId: string,
  setByUserId: string | null,
  rows: T[],
): Promise<{ rows: T[]; hidden: number }> {
  const all = { rows, hidden: 0 };
  if (rows.length === 0 || setByUserId === userId || (await canAdminister(userId, branchId))) return all;
  const restriction = await pupilRestriction(userId);
  if (!restriction) return all;
  const found = await prisma.studentRecord.findMany({
    where: { AND: [{ id: { in: rows.map((r) => r.studentId) } }, restriction] },
    select: { id: true },
  });
  const mine = new Set(found.map((s) => s.id));
  const seen = rows.filter((r) => mine.has(r.studentId));
  return { rows: seen, hidden: rows.length - seen.length };
}

/// The sign-in of whoever set a piece of work: the staff record it names, else (someone with no staff record) the audit entry written when it was created; null when neither says.
export async function setterOf(work: { id: string; createdById: string | null }): Promise<string | null> {
  if (work.createdById) {
    const staff = await prisma.staffRecord.findUnique({ where: { id: work.createdById }, select: { userId: true } });
    if (staff?.userId) return staff.userId;
  }
  const made = await prisma.auditLog.findFirst({
    where: { targetId: work.id, action: { in: ["ASSIGNMENT_CREATED", "QUIZ_CREATED"] } },
    select: { actorUserId: true },
  });
  return made?.actorUserId ?? null;
}
