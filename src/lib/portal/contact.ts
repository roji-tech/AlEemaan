import { phoneKey } from "@/lib/programs/people-rules";

// What a parent may type in place of an admission number (task 0188): their phone number or their e-mail address. An admission number with letters or a slash is neither. Pure.

export type Contact = { email: string } | { phoneKey: string };

export function contactOf(typed: string): Contact | null {
  const value = typed.trim();
  if (value.includes("@")) return { email: value.toLowerCase() };
  if (!/^\+?[\d\s().-]+$/.test(value)) return null;
  const key = phoneKey(value);
  return key ? { phoneKey: key } : null;
}
