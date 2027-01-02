"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// A table in a box that scrolls sideways, which says so when, and only when, there is something to the side (task 0197): on a phone a report card's grade and remark were off
// screen with nothing to show it. The sentence is for the screen alone: never printed, and taken out of the copy a PDF is drawn from (`data-screen-only`).
export function ScrollRegion({
  label,
  className,
  wrapperClassName,
  hintClassName = "text-fg-muted",
  children,
}: {
  label: string;
  /// The scrolling box.
  className: string;
  wrapperClassName?: string;
  /// The sentence's colour. A card printed on white paper stays white in the dark theme, so it names a dark one.
  hintClassName?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [wider, setWider] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWider(el.scrollWidth > el.clientWidth + 2);
    // The observer reports once when it starts, so no state is set while rendering. The table is watched too: it can grow while the box stays as it is.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={wrapperClassName}>
      {wider && (
        <p data-screen-only className={`mb-1 text-xs print:hidden ${hintClassName}`}>
          Swipe sideways to see the whole table.
        </p>
      )}
      <div ref={box} role="region" aria-label={label} tabIndex={0} className={className}>
        {children}
      </div>
    </div>
  );
}
