"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { OptionalChooser } from "@/components/teaching/OptionalChooser";

/// A button that opens the optional-subject chooser from a server-rendered page and reads the page again after saving.
export function OptionalChooserButton({
  armId,
  armLabel,
  subjectId,
  pupilId,
  className,
  label,
  ariaLabel,
}: {
  armId: string;
  armLabel: string;
  subjectId?: string;
  pupilId?: string;
  className: string;
  label: string;
  ariaLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" aria-label={ariaLabel} onClick={() => setOpen(true)}>
        {label}
      </button>
      <OptionalChooser
        armId={armId}
        armLabel={armLabel}
        subjectId={subjectId}
        pupilId={pupilId}
        open={open}
        onClose={() => setOpen(false)}
        onSaved={() => router.refresh()}
      />
    </>
  );
}
