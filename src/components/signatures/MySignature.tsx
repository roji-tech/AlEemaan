"use client";

import { useEffect, useState } from "react";
import { getJson } from "@/components/auth/postJson";
import { SignatureSlot } from "@/components/signatures/SignatureSlot";
import { Alert } from "@/components/ui/Alert";

// A member of staff's own signature for report cards (task 0146), on the Account page: one per school they teach in. Only the person themself can put one here.

function ForSchool({ staffId, school, several }: { staffId: string; school: string; several: boolean }) {
  const [state, setState] = useState<{ src: string | null; mayUpload: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endpoint = `/api/v1/staff/${encodeURIComponent(staffId)}/signature`;

  useEffect(() => {
    let live = true;
    void getJson(endpoint).then((reply) => {
      if (!live) return;
      if (!reply.ok) return setError(reply.message ?? "Couldn't load your signature.");
      setState(reply.data as unknown as { src: string | null; mayUpload: boolean });
    });
    return () => {
      live = false;
    };
  }, [endpoint]);

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!state)
    return (
      <p className="text-sm text-fg-muted" aria-busy="true">
        Loading…
      </p>
    );
  return (
    <SignatureSlot
      title={several ? `My signature (${school})` : "My signature"}
      hint="Sign on plain white paper and photograph it. It is printed on the report cards of the class you are class teacher of, once the results are published."
      src={state.src}
      endpoint={endpoint}
      canUpload={state.mayUpload}
      onChanged={(src) => setState({ ...state, src })}
    />
  );
}

export function MySignature({ records }: { records: readonly { staffId: string; school: string }[] }) {
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {records.map((r) => (
        <ForSchool key={r.staffId} staffId={r.staffId} school={r.school} several={records.length > 1} />
      ))}
    </div>
  );
}
