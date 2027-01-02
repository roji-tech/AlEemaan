"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getJson, sendJson } from "@/components/auth/postJson";
import { Alert } from "@/components/ui/Alert";
import { CheckboxField } from "@/components/ui/CheckboxField";

// Task 0201: one choice for the school of whether Arabic names lead on screen. A branch keeps its own on the Branches page.
const API = "/api/v1/settings/arabic-names";

export function ArabicNamesPanel() {
  const router = useRouter();
  const [arabicFirst, setArabicFirst] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void getJson(API).then((reply) => {
      if (!live) return;
      if (reply.ok) setArabicFirst((reply.data as unknown as { arabicFirst: boolean }).arabicFirst);
      else setError("Couldn't load this setting.");
    });
    return () => {
      live = false;
    };
  }, []);

  async function save(wanted: boolean) {
    setSaving(true);
    setError(null);
    const reply = await sendJson(API, "PATCH", { arabicFirst: wanted });
    setSaving(false);
    if (!reply.ok) return setError(reply.message ?? "That didn't work.");
    setArabicFirst(wanted);
    router.refresh(); // the order is read by the layout: every screen takes it at once
  }

  return (
    <section
      aria-labelledby="arabic-names-heading"
      className="max-w-3xl space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-card"
    >
      <div>
        <h2 id="arabic-names-heading" className="text-base font-semibold text-fg">
          Arabic names
        </h2>
        <p className="mt-1 text-sm text-fg-muted">
          Where a pupil, member of staff, class, subject, session or branch has an Arabic name, show it first. A branch can choose for
          itself on the Branches page. Printed documents keep their own layouts.
        </p>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {arabicFirst === null ? (
        !error && <p className="text-sm text-fg-muted">Loading…</p>
      ) : (
        <CheckboxField
          label="Show Arabic names first"
          checked={arabicFirst}
          disabled={saving}
          onChange={(e) => void save(e.target.checked)}
        />
      )}
    </section>
  );
}
