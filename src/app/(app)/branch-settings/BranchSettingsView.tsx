"use client";

import { ProgramsSettingsPanel } from "@/components/programs/ProgramsSettingsPanel";
import { BranchProfilePanel } from "@/components/settings/BranchProfilePanel";
import { FamilySecretsPanel } from "@/components/settings/FamilySecretsPanel";
import { LoginSwitchPanel } from "@/components/settings/LoginSwitchPanel";
import { ReportCardOptionsPanel } from "@/components/settings/ReportCardOptionsPanel";
import { StaffPermissionsPanel } from "@/components/settings/StaffPermissionsPanel";
import { PageHeader } from "@/components/shell/PageHeader";
import { ReportSignaturesPanel } from "@/components/signatures/ReportSignaturesPanel";
import { StandingSettingsPanel } from "@/components/standing/StandingSettingsPanel";
import { Tabs, panelId, tabId } from "@/components/ui/Tabs";
import { useTabParam } from "@/components/ui/useTabParam";
import type { BranchLoginRow } from "@/lib/auth/login-switch-rules";
import { BRANCH_SETTINGS_TAB_IDS } from "@/lib/search/tab-ids";

// The tabs of Branch settings (task 0151): the same panels the superadmin's Settings and the other pages use, given only this administrator's branches.

const TABS: readonly { id: (typeof BRANCH_SETTINGS_TAB_IDS)[number]; label: string }[] = [
  { id: "staff", label: "Staff access" },
  { id: "details", label: "Branch details" },
  { id: "signatures", label: "Report signatures" },
  { id: "signin", label: "Sign-in access" },
  { id: "programs", label: "Programs" },
  { id: "discipline", label: "Discipline" },
];

export function BranchSettingsView({
  branches,
  loginBranches,
}: {
  branches: { id: string; name: string }[];
  loginBranches: BranchLoginRow[];
}) {
  const [active, setActive] = useTabParam(BRANCH_SETTINGS_TAB_IDS, "staff");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Branch settings"
        description={`What you can set for ${branches.length === 1 ? branches[0].name : "your branches"}. The school-wide settings are the superadmin's.`}
      />
      <Tabs label="Branch settings sections" prefix="branch-settings" tabs={TABS} active={active} onChange={setActive} className="mt-0" />
      <div role="tabpanel" id={panelId("branch-settings", active)} aria-labelledby={tabId("branch-settings", active)} className="space-y-6">
        {active === "staff" && <StaffPermissionsPanel branches={branches} />}
        {active === "details" && <BranchProfilePanel branches={branches} />}
        {active === "signatures" && (
          <>
            <ReportSignaturesPanel branches={branches} />
            <ReportCardOptionsPanel branches={branches} />
          </>
        )}
        {active === "signin" && (
          <>
            <LoginSwitchPanel initial={loginBranches} canBulk={false} />
            <FamilySecretsPanel />
          </>
        )}
        {active === "programs" && <ProgramsSettingsPanel />}
        {active === "discipline" && <StandingSettingsPanel />}
      </div>
    </div>
  );
}
