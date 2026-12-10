import type { MenuAction } from "@/components/ui/ActionsMenu";
import { KIND_TEXT, kindsFor, type StandingCan } from "@/components/standing/model";
import type { StandingAsk } from "@/components/standing/StandingDialog";
import type { Member } from "./model";

/// What can be done to one person, for the Actions button on their item (a list that opens and closes): change them, add them to another branch, set their role in every branch (superadmin), then end or pause
/// their access, then the superadmin switch, then their history. A person who is signed in as you, or whom you may not touch (a branch administrator and an administrator), has none (an empty list, so the item draws no button).
/// The accessible names are the ones the separate buttons had ("Deactivate Tola Teacher"), so a screen reader hears the same words. The list goes to `<Item menu={{ name, actions }}>`.
export function memberActions({
  member,
  name,
  self,
  locked,
  can,
  isSuperAdmin,
  canAddBranch,
  busy,
  onEdit,
  onAddBranch,
  onBranchRoles,
  onDeactivate,
  onStanding,
  onSuperAdmin,
  onReactivate,
  onHistory,
}: {
  member: Member;
  name: string;
  self: boolean;
  locked: boolean;
  /// What this caller may do about standing in the person's branch.
  can: StandingCan;
  isSuperAdmin: boolean;
  /// The caller can invite to more than one branch: with a single branch to offer there is nowhere else to add anyone (display only: the API decides).
  canAddBranch: boolean;
  busy: boolean;
  onEdit: (member: Member) => void;
  onAddBranch: (member: Member) => void;
  onBranchRoles: (member: Member) => void;
  onDeactivate: (member: Member) => void;
  onStanding: (member: Member, kind: StandingAsk["kind"]) => void;
  onSuperAdmin: (member: Member) => void;
  onReactivate: (member: Member) => void;
  onHistory: (member: Member) => void;
}): MenuAction[] {
  if (self || locked) return [];
  const actions: MenuAction[] = [];
  const standing = (kind: StandingAsk["kind"]): MenuAction => ({
    id: kind,
    label: KIND_TEXT[kind],
    ariaLabel: `${KIND_TEXT[kind]} ${name}`,
    onSelect: () => onStanding(member, kind),
  });
  // Their role in every branch at once (task 0180). A superadmin's to set, and only worth showing when there is more than one branch.
  const branchRoles: MenuAction = {
    id: "branch-roles",
    label: "Branches and roles",
    ariaLabel: `Branches and roles for ${name}`,
    onSelect: () => onBranchRoles(member),
  };
  const mayRoles = isSuperAdmin && canAddBranch;
  if (member.status === "active") {
    actions.push({
      id: "edit",
      label: "Edit role or branch",
      ariaLabel: `Change role or branch for ${name}`,
      onSelect: () => onEdit(member),
    });
    if (canAddBranch) {
      actions.push({
        id: "add-branch",
        label: "Add to another branch",
        ariaLabel: `Add ${name} to another branch`,
        onSelect: () => onAddBranch(member),
      });
    }
    if (mayRoles) actions.push(branchRoles);
    actions.push({ id: "deactivate", label: "Deactivate", ariaLabel: `Deactivate ${name}`, onSelect: () => onDeactivate(member) });
    for (const kind of kindsFor("staff", member.standing, can)) actions.push(standing(kind));
    if (isSuperAdmin) {
      actions.push({
        id: "superadmin",
        label: member.isSuperAdmin ? "Remove superadmin" : "Make superadmin",
        ariaLabel: `${member.isSuperAdmin ? "Remove superadmin from" : "Make superadmin"} ${name}`,
        onSelect: () => onSuperAdmin(member),
      });
    }
  } else if (member.standing === "ACTIVE") {
    actions.push({
      id: "reactivate",
      label: "Reactivate",
      ariaLabel: `Reactivate ${name}`,
      disabled: busy,
      onSelect: () => onReactivate(member),
    });
    if (mayRoles) actions.push(branchRoles);
  } else {
    // Suspended or terminated: it ends with the action that records why, not with a plain reactivation.
    for (const kind of kindsFor("staff", member.standing === "SUSPENDED" ? "SUSPENDED" : "TERMINATED", can)) actions.push(standing(kind));
  }
  actions.push({ id: "history", label: "History", ariaLabel: `Standing history of ${name}`, onSelect: () => onHistory(member) });
  return actions;
}
