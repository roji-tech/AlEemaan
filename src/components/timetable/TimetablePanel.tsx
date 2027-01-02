"use client";

import { BranchPicker } from "@/components/ui/BranchPicker";
import { useBranchSelection } from "@/components/ui/useBranchSelection";
import { useState, useEffect, useCallback } from "react";
import { TimetableCanvas } from "./TimetableCanvas";
import type { SlotDto } from "./SlotEditModal";
import { classLabel } from "@/lib/academics/class-label";
import { DEFAULT_SCHOOL_DAYS } from "@/lib/academics/school-days-rules";

export interface TimetablePanelProps {
  /// `canEdit`: the person administers that branch (task 0180: they may in one and not in another).
  branches: { id: string; name: string; canEdit: boolean }[];
}

export function TimetablePanel({ branches }: TimetablePanelProps) {
  const [selectedBranchId, setSelectedBranchId] = useBranchSelection(branches);
  const isAdmin = branches.some((b) => b.id === selectedBranchId && b.canEdit);
  const [slots, setSlots] = useState<SlotDto[]>([]);
  const [classArms, setClassArms] = useState<{ id: string; name: string; schoolDays: number[] }[]>([]);
  const [subjects, setSubjects] = useState<{ id: string; name: string; code?: string | null }[]>([]);
  const [teachers, setTeachers] = useState<{ id: string; name: string }[]>([]);
  // The branch's school days (task 0200): the grid's columns. Monday to Friday if they cannot be read.
  const [schoolDays, setSchoolDays] = useState<readonly number[]>(DEFAULT_SCHOOL_DAYS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (branchId: string) => {
    if (!branchId) return;
    setLoading(true);
    setError(null);

    try {
      // 1. Fetch slots
      const slotsRes = await fetch(`/api/v1/timetable?branchId=${branchId}`);
      const slotsData = await slotsRes.json();
      if (!slotsRes.ok) throw new Error(slotsData.error?.message || "Failed to load slots");
      setSlots(slotsData.data || []);

      // 2. Fetch academic reference data (arms, subjects, staff) and the school days
      const [armsRes, subsRes, staffRes, daysRes] = await Promise.all([
        fetch(`/api/v1/academics/class-groups?branchId=${branchId}`),
        fetch(`/api/v1/academics/subjects?branchId=${branchId}`),
        fetch(`/api/v1/staff?branchId=${branchId}`),
        fetch(`/api/v1/settings/school-days?branchId=${branchId}`),
      ]);
      setSchoolDays(daysRes.ok ? (await daysRes.json()).data.days : DEFAULT_SCHOOL_DAYS);

      if (armsRes.ok) {
        // There is no list-arms route (GET /academics/arms does not exist, so this used to leave the list empty and no period could ever be scheduled):
        // the arms come with their class from the class-groups list.
        const d = await armsRes.json();
        const groups: { name: string; schoolDays: number[]; arms: { id: string; name: string; isDefault?: boolean }[] }[] =
          d.data?.classGroups ?? [];
        setClassArms(groups.flatMap((g) => g.arms.map((a) => ({ id: a.id, name: classLabel(g.name, a), schoolDays: g.schoolDays }))));
      }
      if (subsRes.ok) {
        const d = await subsRes.json();
        setSubjects(d.data?.subjects || d.data || []);
      }
      if (staffRes.ok) {
        const d = await staffRes.json();
        const staffList = d.data?.staff || d.data || [];
        setTeachers(
          staffList.map((s: { id: string; firstName: string; lastName: string }) => ({
            id: s.id,
            name: `${s.firstName} ${s.lastName}`,
          })),
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load timetable data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedBranchId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loading timetable data when selected branch changes
      void loadData(selectedBranchId);
    }
  }, [selectedBranchId, loadData]);

  return (
    <div className="space-y-6">
      {/* Branch selector if more than one branch is available */}
      {branches.length > 1 && <BranchPicker branches={branches} value={selectedBranchId} onChange={setSelectedBranchId} />}

      {error && <div className="rounded-xl border border-danger-line bg-danger-bg p-3 text-xs text-danger-text">{error}</div>}

      {loading ? (
        <div className="flex h-64 items-center justify-center rounded-2xl border border-line bg-surface">
          <p className="text-xs font-medium text-fg-muted animate-pulse">Loading weekly timetable canvas...</p>
        </div>
      ) : (
        <TimetableCanvas
          branchId={selectedBranchId}
          slots={slots}
          classArms={classArms}
          subjects={subjects}
          teachers={teachers}
          schoolDays={schoolDays}
          readOnly={!isAdmin}
          onRefresh={() => loadData(selectedBranchId)}
        />
      )}
    </div>
  );
}
