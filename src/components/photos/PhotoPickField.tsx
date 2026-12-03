"use client";

import { useEffect, useMemo, useState } from "react";
import { PhotoDialog } from "@/components/photos/PhotoDialog";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";

// The optional photograph on a form that makes a new person (task 0144): chosen and cropped now, sent by the form once the record exists.

export function PhotoPickField({
  initials,
  value,
  onChange,
}: {
  initials: string;
  value: Blob | null;
  onChange: (picture: Blob | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const preview = useMemo(() => (value ? URL.createObjectURL(value) : null), [value]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  return (
    <fieldset className="flex items-center gap-4">
      <legend className="sr-only">Photo (optional)</legend>
      <Avatar initials={initials || "?"} src={preview} size="lg" />
      <div className="min-w-0">
        <p className="text-xs font-semibold tracking-wide text-fg-2 uppercase">Photo (optional)</p>
        <div className="mt-1 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog">
            {value ? "Change photo" : "Add photo"}
          </Button>
          {value && (
            <Button variant="ghost" onClick={() => onChange(null)}>
              Remove photo
            </Button>
          )}
        </div>
      </div>
      <PhotoDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Choose a photo"
        initials={initials || "?"}
        current={preview}
        saveLabel="Use this photo"
        onSave={async (picture) => {
          onChange(picture);
          setOpen(false);
          return null;
        }}
      />
    </fieldset>
  );
}
