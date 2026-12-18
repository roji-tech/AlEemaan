"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getJson, sendJson } from "@/components/auth/postJson";
import { BellIcon } from "@/components/ui/icons";
import { useOutsideClick } from "@/components/ui/useOutsideClick";

// The administrator's notifications (task 0153): a bell in the top bar with the number unread, and the newest ones in a panel. Read on arrival, on each page opened, once a minute while
// the tab is in view, and when the panel is opened. Presentation only: the API answers each person their own.

type Item = {
  id: string;
  kind: "PUPIL_ADDED" | "PUPIL_CHANGED" | "PUPIL_PHOTO" | "GUARDIAN_SUGGESTED";
  read: boolean;
  at: string;
  actor: string;
  studentId: string | null;
  student: string | null;
  className: string | null;
  changed: string[];
  /// How many pupils a guardian suggestion is for.
  pupils: number | null;
  branch: string;
};
type Notices = { unread: number; items: Item[] };

const FIELDS: Record<string, string> = {
  firstName: "first name",
  middleName: "middle name",
  lastName: "last name",
  arabicText: "Arabic name",
  gender: "gender",
  dateOfBirth: "date of birth",
  residence: "day or boarding",
};
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const EVERY_MS = 60_000;

export function noticeText(item: Pick<Item, "kind" | "student" | "className" | "changed"> & { pupils?: number | null }): string {
  const pupil = item.student ?? "a pupil";
  const where = item.className ? ` of ${item.className}` : "";
  if (item.kind === "GUARDIAN_SUGGESTED")
    return `suggested a guardian for ${item.pupils === 1 ? "1 pupil" : `${item.pupils ?? "some"} pupils`}`;
  if (item.kind === "PUPIL_ADDED") return `added ${pupil}${item.className ? ` to ${item.className}` : ""}`;
  if (item.kind === "PUPIL_PHOTO") return `changed the photo of ${pupil}${where}`;
  const what = item.changed.map((f) => FIELDS[f] ?? f).join(", ");
  return `changed ${what || "details"} of ${pupil}${where}`;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function NotificationsBell() {
  const pathname = usePathname();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Notices | null>(null);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    const reply = await getJson("/api/v1/notifications");
    setFailed(!reply.ok);
    if (reply.ok) setData(reply.data as unknown as Notices);
  }, []);

  // Each page opened closes the panel and reads again.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading on arrival and on each page is what this effect is for
    void load();
  }, [load, pathname]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);
  useOutsideClick(rootRef, () => setOpen(false), open, false);
  // The link in the e-mail ends `?notices=1`: arrive with the panel open, and take the word out of the address so a reload does not open it again.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("notices") !== "1") return;
    url.searchParams.delete("notices");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known once on screen
    setOpen(true);
    buttonRef.current?.focus();
  }, []);

  const unread = data?.unread ?? 0;

  async function mark(body: { all: true } | { ids: string[] }) {
    const reply = await sendJson("/api/v1/notifications", "PATCH", body);
    if (reply.ok) await load();
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (open && next && !rootRef.current?.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        onClick={() => {
          setOpen((value) => !value);
          if (!open) void load();
        }}
        className={`relative flex h-11 w-11 items-center justify-center rounded-xl text-fg-2 hover:bg-surface-2 hover:text-fg ${FOCUS}`}
      >
        <BellIcon className="h-5 w-5" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-strong px-1 text-[11px] font-bold text-white"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="region"
          // not "Notifications": the pop-up messages (Toaster) are a region of that name, and two cannot be told apart
          aria-label="Your notifications"
          className="fixed inset-x-3 top-16 z-30 max-h-[70vh] overflow-y-auto rounded-2xl border border-line bg-surface shadow-menu sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-1.5 sm:w-88"
        >
          <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
            <p className="text-sm font-semibold text-fg">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void mark({ all: true })}
                className={`min-h-11 rounded-md px-1 text-sm font-semibold text-brand-fg hover:underline ${FOCUS}`}
              >
                Mark all as read
              </button>
            )}
          </div>
          {failed && <p className="px-4 py-3 text-sm text-danger-fg">Couldn&apos;t load your notifications.</p>}
          {!failed && data?.items.length === 0 && (
            <p className="px-4 py-4 text-sm text-fg-muted">
              Nothing yet. A class teacher adding or changing a pupil, or suggesting a guardian, shows here.
            </p>
          )}
          <ul className="divide-y divide-line">
            {data?.items.map((item) => {
              const body = (
                <>
                  <span className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.read ? "bg-transparent" : "bg-brand-fg"}`}
                    />
                    <span className="min-w-0">
                      <span className={`block text-sm wrap-break-word text-fg ${item.read ? "" : "font-semibold"}`}>
                        {item.actor} {noticeText(item)}
                      </span>
                      <span className="block text-xs text-fg-muted">
                        {item.branch} · {when(item.at)}
                        {item.read ? "" : <span className="sr-only"> · unread</span>}
                      </span>
                    </span>
                  </span>
                </>
              );
              const target =
                item.kind === "GUARDIAN_SUGGESTED" ? "/approvals?tab=suggestions" : item.studentId ? `/students/${item.studentId}` : null;
              const row = `block px-4 py-3 hover:bg-surface-2 ${FOCUS} focus-visible:-outline-offset-2`;
              return (
                <li key={item.id}>
                  {target ? (
                    <Link
                      href={target}
                      prefetch={false}
                      className={row}
                      onClick={() => {
                        setOpen(false);
                        if (!item.read) void mark({ ids: [item.id] });
                      }}
                    >
                      {body}
                    </Link>
                  ) : (
                    <p className="px-4 py-3">{body}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
