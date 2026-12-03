"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PupilDetailsDialog, type EditedPupil } from "@/components/students/PupilDetailsDialog";

// "Edit details" on a pupil's file (task 0142): the button, and the same window the Students list opens.

export function EditPupilDetails({
  pupil,
  today,
  photos,
  className,
}: {
  pupil: EditedPupil;
  today: string;
  photos: boolean;
  className: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Edit details
      </button>
      <PupilDetailsDialog
        open={open}
        pupil={pupil}
        today={today}
        photos={photos}
        onClose={() => setOpen(false)}
        onSaved={() => router.refresh()}
      />
    </>
  );
}
