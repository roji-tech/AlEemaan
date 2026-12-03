"use client";

import { useState } from "react";

// A person's face, or their initials when there is none (task 0143; photos in task 0144). Decorative: the name is always written beside it. A picture that cannot be loaded falls back to
// the initials rather than showing a broken image.

const SIZE = {
  xs: "h-8 w-8 text-xs",
  rail: "h-9 w-9 text-xs",
  sm: "h-10 w-10 text-xs",
  md: "h-11 w-11 text-sm",
  lg: "h-16 w-16 text-lg",
  xl: "h-24 w-24 text-2xl sm:h-28 sm:w-28",
} as const;

export type AvatarSize = keyof typeof SIZE;

export function Avatar({
  initials,
  src,
  size = "md",
  solid = false,
}: {
  initials: string;
  src?: string | null;
  size?: AvatarSize;
  /// The filled brand circle of the shell (the signed-in person), rather than the tinted one of lists.
  solid?: boolean;
}) {
  // Which picture failed, so that a new one is tried.
  const [failed, setFailed] = useState<string | null>(null);
  const shown = src && src !== failed ? src : null;
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold ${solid ? "bg-brand-strong text-white" : "bg-brand-tint text-brand-fg"} ${SIZE[size]}`}
    >
      {initials}
      {shown && (
        // eslint-disable-next-line @next/next/no-img-element -- the photo comes from our own access-checked route; the image optimiser would fetch it without the person's session
        <img
          src={shown}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(shown)}
          className="absolute inset-0 h-full w-full bg-surface-2 object-cover"
        />
      )}
    </span>
  );
}
