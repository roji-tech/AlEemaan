"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PhotoDialog } from "@/components/photos/PhotoDialog";
import { Avatar, type AvatarSize } from "@/components/ui/Avatar";
import { CameraIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toaster";
import { deletePhoto, uploadPhoto } from "@/lib/photos/client";

// A person's picture with the way to add, replace or remove it (task 0144), saved at once. Show it only to someone who may change the photo; others get a plain Avatar.

export function PhotoEditor({
  name,
  initials,
  photo,
  endpoint,
  size = "xl",
  onChanged,
}: {
  name: string;
  initials: string;
  photo: string | null;
  /// ".../[id]/photo": POST sets it, DELETE removes it.
  endpoint: string;
  size?: AvatarSize;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  // What this screen just saved, until the page hands in the new address.
  const [saved, setSaved] = useState<{ from: string | null; to: string | null } | null>(null);
  const shown = saved && saved.from === photo ? saved.to : photo;

  const finish = (to: string | null, text: string) => {
    setSaved({ from: photo, to });
    setOpen(false);
    notify({ variant: "success", text });
    onChanged?.();
    router.refresh();
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <Avatar initials={initials} src={shown} size={size} />
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`${shown ? "Change" : "Add"} the photo of ${name}`}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-brand-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <CameraIcon aria-hidden="true" className="h-4 w-4" />
        {shown ? "Change photo" : "Add photo"}
      </button>
      <PhotoDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Photo of ${name}`}
        initials={initials}
        current={shown}
        onSave={async (picture) => {
          const done = await uploadPhoto(endpoint, picture);
          if (!done.ok) return done.message;
          finish(done.photoUrl, "Photo saved.");
          return null;
        }}
        onRemove={async () => {
          const done = await deletePhoto(endpoint);
          if (!done.ok) return done.message;
          finish(null, "Photo removed.");
          return null;
        }}
      />
    </div>
  );
}
