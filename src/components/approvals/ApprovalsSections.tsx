"use client";

import { useTabParam } from "@/components/ui/useTabParam";
import { APPROVALS_TAB_IDS } from "@/lib/search/tab-ids";
import type { BranchChoice } from "@/components/academics/common";
import { RequestsPanel } from "@/components/approvals/RequestsPanel";
import { LayoutPanel } from "@/components/approvals/LayoutPanel";
import { BranchProfilePanel } from "@/components/settings/BranchProfilePanel";
import { VerificationPanel } from "@/components/approvals/VerificationPanel";
import { SelfApprovalPanel } from "@/components/approvals/SelfApprovalPanel";
import { EmailChangesPanel } from "@/components/approvals/EmailChangesPanel";
import { GuardianSuggestionsPanel } from "@/components/approvals/GuardianSuggestionsPanel";
import { Tabs, panelId, tabId } from "@/components/ui/Tabs";

// The Approvals page's sections behind one tab list, drawn by the shared Tabs (task 0089: a margin above the strip, and a strip that scrolls sideways on a phone instead of squeezing
// five labels). Only the active section is mounted. Presentation only - the settings APIs decide who may do what.
type SectionId = "requests" | "email" | "suggestions" | "layout" | "verification" | "self";

export function ApprovalsSections({
  branches,
  isSuperAdmin,
  emailChangesWaiting = 0,
  suggestionsWaiting = 0,
}: {
  branches: BranchChoice[];
  isSuperAdmin: boolean;
  /// How many email-address changes wait for THIS administrator (task 0088), shown on the tab.
  emailChangesWaiting?: number;
  /// How many guardian suggestions by class teachers wait in the branches this administrator runs (task 0194), shown on the tab.
  suggestionsWaiting?: number;
}) {
  const sections: { id: SectionId; label: string }[] = [
    { id: "requests", label: "Requests" },
    { id: "email", label: emailChangesWaiting > 0 ? `Email changes (${emailChangesWaiting})` : "Email changes" },
    { id: "suggestions", label: suggestionsWaiting > 0 ? `Guardian suggestions (${suggestionsWaiting})` : "Guardian suggestions" },
    { id: "layout", label: "Report cards" },
    { id: "verification", label: "Verification page" },
    ...(isSuperAdmin ? [{ id: "self" as const, label: "Self-approval" }] : []),
  ];
  const [active, setActive] = useTabParam(
    APPROVALS_TAB_IDS.filter((id) => id !== "self" || isSuperAdmin), // `self` is not a tab for anyone else: an address asking for it opens the first tab
    "requests",
  );

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <Tabs label="Approvals sections" prefix="approvals" tabs={sections} active={active} onChange={setActive} />
      </div>
      <div role="tabpanel" id={panelId("approvals", active)} aria-labelledby={tabId("approvals", active)}>
        {active === "requests" && <RequestsPanel branches={branches} />}
        {active === "email" && <EmailChangesPanel />}
        {active === "suggestions" && <GuardianSuggestionsPanel />}
        {active === "layout" && (
          <div className="space-y-8">
            <LayoutPanel branches={branches} isSuperAdmin={isSuperAdmin} />
            {/* Task 0115: the principal, motto, address and phone the branch's cards print; an administrator edits only the branches they administer. */}
            {branches.some((b) => b.canEdit) && <BranchProfilePanel branches={branches.filter((b) => b.canEdit)} />}
          </div>
        )}
        {active === "verification" && <VerificationPanel branches={branches} isSuperAdmin={isSuperAdmin} />}
        {active === "self" && <SelfApprovalPanel branches={branches} />}
      </div>
    </div>
  );
}
