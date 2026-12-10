"use client";

import { useState, useEffect, useCallback } from "react";
import { AnnouncementsFeed } from "./AnnouncementsFeed";
import type { AnnouncementItem } from "./AnnouncementComposerModal";

export interface AnnouncementsPanelProps {
  branches: { id: string; name: string }[];
  /// The branches this person may publish in.
  publishTo: { id: string; name: string }[];
  isSuperAdmin: boolean;
  canCreate: boolean;
  currentUserId: string;
}

export function AnnouncementsPanel({ branches, publishTo, isSuperAdmin, canCreate, currentUserId }: AnnouncementsPanelProps) {
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/v1/announcements");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to load announcements");
      setAnnouncements(json.data || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load announcements feed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading feed data on mount
    void loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-line bg-surface">
        <p className="text-xs font-medium text-fg-muted animate-pulse">Loading announcements feed...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-danger-line bg-danger-bg p-3 text-xs text-danger-text">{error}</div>}

      <AnnouncementsFeed
        announcements={announcements}
        branches={branches}
        publishTo={publishTo}
        isSuperAdmin={isSuperAdmin}
        canCreate={canCreate}
        currentUserId={currentUserId}
        onRefresh={loadData}
      />
    </div>
  );
}
