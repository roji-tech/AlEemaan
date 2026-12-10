import type { SelectOption } from "@/components/ui/SelectField";
import { ROLE_LABELS } from "@/lib/roles";

// What the Users page gets from the members/invitations API (plan §0.5.4), and the small display rules around it.

export type RoleName = keyof typeof ROLE_LABELS;
export type BranchOption = { id: string; name: string };

export type Member = {
  /// The MEMBERSHIP's id — what every action addresses (the schema allows one person several; the id keeps each action unambiguous).
  id: string;
  userId: string;
  name: string | null;
  email: string | null;
  role: RoleName;
  branchId: string;
  branchName: string;
  /// School-wide authority, independent of the role held in this branch.
  isSuperAdmin: boolean;
  /// May approve the results in their scope (task 0039). Set only by a superadmin.
  canApproveResults: boolean;
  /// May read the results, answers and turn-ins of the branch's forms (never the answer key, never write). Given by an administrator of the branch.
  canViewFormResults: boolean;
  status: "active" | "deactivated";
  /// Why a deactivated membership is not active: suspended (until a date, or until lifted) or terminated, as opposed to simply deactivated (task 0045).
  standing: "ACTIVE" | "SUSPENDED" | "TERMINATED";
  standingUntil: string | null;
  joinedAt: string;
};

export type Invitation = {
  id: string;
  email: string;
  role: RoleName;
  branchId: string;
  branchName: string;
  invitedByName: string | null;
  createdAt: string;
  /// When the link was sent; null for a draft (task 0101 D2).
  sentAt?: string | null;
  /// Null for a draft: no link yet, so nothing to run out.
  expiresAt: string | null;
  status: "pending" | "expired" | "draft";
  /// What accepting will set up for a teacher (task 0172); absent or null = nothing preset.
  teaching?: { classTeacherOf: number; subjects: number } | null;
};

/// One answer of POST /api/v1/invitations/resend, for one invitation.
export type ResendAnswer = "sent" | "gone" | "recent" | "rate-limited";

/// What the page says after resending several (task 0156). `waiting` counts those not reached because of the administrator's own limit.
export function resentText({ sent, gone, recent, waiting }: { sent: number; gone: number; recent: number; waiting: number }): string {
  const parts = [
    sent === 0
      ? "No invitation was resent."
      : sent === 1
        ? "1 invitation sent again. Its earlier link no longer works."
        : `${sent} invitations sent again. Their earlier links no longer work.`,
  ];
  if (gone > 0) parts.push(`${gone} ${gone === 1 ? "was" : "were"} no longer open.`);
  if (recent > 0) parts.push(`${recent} ${recent === 1 ? "was" : "were"} resent several times just now: wait a few minutes.`);
  if (waiting > 0) parts.push(`${waiting} ${waiting === 1 ? "is" : "are"} still ticked: too many in a few minutes, try again shortly.`);
  return parts.join(" ");
}

export type PageMeta = { page: number; limit: number; total: number; pages: number; hasNext: boolean };

export const ROLE_OPTIONS: SelectOption[] = (Object.keys(ROLE_LABELS) as RoleName[]).map((role) => ({
  value: role,
  label: ROLE_LABELS[role],
}));

/// What a caller may assign: a branch administrator never makes an administrator (the API refuses it too), a superadmin may.
export const roleOptionsFor = (isSuperAdmin: boolean): SelectOption[] =>
  isSuperAdmin ? ROLE_OPTIONS : ROLE_OPTIONS.filter((option) => option.value !== "ADMIN");

/// Roles that can be given the right to approve results, or to read form results: teaching and non-teaching staff (an administrator already can; a pupil or a parent never).
export const canBeApprover = (role: RoleName): boolean => role === "TEACHING_STAFF" || role === "NON_TEACHING_STAFF";

export const displayName = (member: Pick<Member, "name" | "email">) => member.name?.trim() || member.email || "Unnamed person";

const UNITS: [string, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/// "Expires in 6 days" · "Expires in 3 hours" · "Expires in 1 minute" · "Expired".
export function expiryText(expiresAt: string | null, now: number = Date.now()): string {
  if (expiresAt === null) return "Draft: not sent yet";
  const left = new Date(expiresAt).getTime() - now;
  if (left <= 0) return "Expired";
  for (const [unit, size] of UNITS) {
    const count = Math.floor(left / size);
    if (count >= 1) return `Expires in ${count} ${unit}${count === 1 ? "" : "s"}`;
  }
  return "Expires in under a minute";
}

/// "Sent 26 Nov 2026, 14:20" for a sent invitation, "Saved 26 Nov 2026, 14:20" for a draft (shown in the viewer's own time zone). `sentAt` can be missing on a row from before it was recorded:
/// the creation time is the same moment for those.
export function sentText(i: Pick<Invitation, "status" | "createdAt" | "sentAt">): string {
  const when = new Date((i.status === "draft" ? i.createdAt : (i.sentAt ?? i.createdAt)) as string).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `${i.status === "draft" ? "Saved" : "Sent"} ${when}`;
}
