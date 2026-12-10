import type { Invitation } from "./model";

// The history of invitations (task 0117): the ones that are no longer open. Pure, so the sentences are tested without a browser.

export type HistoricInvitation = Omit<Invitation, "status"> & {
  /// `pending` here means "open until it ran out": the row is only listed once its time has passed.
  status: "pending" | "expired";
  acceptedAt: string | null;
  /// The staff record an accepted invitation was sent from, when there is one: the person's file is at /staff/<id>.
  staffRecordId?: string | null;
  revokedAt: string | null;
  revokedByName: string | null;
  /// "revoked by an administrator" or "replaced by a new invitation".
  revokedWhy: string | null;
};

/// Where an accepted invitation's person can be seen (task 0167): their staff file when the invitation came from a staff record, else the Users list searched for the address. Null for an
/// invitation that was never accepted: there is no person.
export const profileHref = (i: Pick<HistoricInvitation, "acceptedAt" | "staffRecordId" | "email">): string | null =>
  !i.acceptedAt
    ? null
    : i.staffRecordId
      ? `/staff/${encodeURIComponent(i.staffRecordId)}`
      : `/users?${new URLSearchParams({ q: i.email })}`;

export type HistoryState = "accepted" | "revoked" | "expired";

/// A draft invitation that was deleted before it was sent: revoked with no link ever made (`sentAt` null).
export const isDeletedDraft = (i: Pick<HistoricInvitation, "revokedAt" | "sentAt">): boolean => i.revokedAt !== null && i.sentAt === null;

export const historyState = (i: Pick<HistoricInvitation, "acceptedAt" | "revokedAt">): HistoryState =>
  i.acceptedAt ? "accepted" : i.revokedAt ? "revoked" : "expired";

const when = (iso: string): string => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/// "Revoked by Ada Admin, 20 Nov 2026, 10:15 (replaced by a new invitation)" · "Accepted 20 Nov 2026, 10:15" · "Ran out 20 Nov 2026, 10:15".
export function historyText(i: HistoricInvitation): string {
  const state = historyState(i);
  if (state === "accepted") return `Accepted ${when(i.acceptedAt!)}`;
  if (state === "revoked") {
    const by = i.revokedByName ? ` by ${i.revokedByName}` : "";
    // A draft that was thrown away before it was ever sent (task 0101 D2).
    if (isDeletedDraft(i)) return `Draft deleted${by}, ${when(i.revokedAt!)}`;
    const why = i.revokedWhy ? ` (${i.revokedWhy})` : "";
    return `Revoked${by}, ${when(i.revokedAt!)}${why}`;
  }
  return `Ran out ${i.expiresAt ? when(i.expiresAt) : ""}`.trim();
}
