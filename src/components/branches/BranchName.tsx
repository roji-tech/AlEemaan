"use client";

import { useArabicLeads } from "@/components/names/Names";
import { ArabicText } from "@/components/ui/ArabicText";

// A branch's name with its Arabic form (task 0201). The one that leads is large, the other stands beside it, smaller. With no Arabic name it is the English name and nothing else.
export type BranchNames = { id: string; name: string; arabicText: string | null };

export function BranchName({ id, name, arabicText }: BranchNames) {
  const leads = useArabicLeads(id);
  if (!arabicText) return <>{name}</>;
  const second = "text-[0.75em] font-medium text-fg-muted";
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      {leads ? (
        <>
          <ArabicText value={arabicText} />
          <span className={second}>{name}</span>
        </>
      ) : (
        <>
          <span>{name}</span>
          <ArabicText value={arabicText} className={second} />
        </>
      )}
    </span>
  );
}
