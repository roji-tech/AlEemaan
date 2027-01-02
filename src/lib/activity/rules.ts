import { resolveSchoolTimeZone, startOfSchoolDay } from "@/lib/question-bank/school-day";

// The rules of the activity log screen (task 0197). Pure: no database.

/// The actor written for what the family sign-in page records (lib/portal/service.ts): it is nobody's account.
export const FAMILY_ACTOR = "family-sign-in";
export const FAMILY_ACTOR_NAME = "Family sign-in page";
export const GONE_ACTOR_NAME = "Removed account";
export const HIDDEN = "hidden";

const SECRET_NAME = /password|secret|token|hash|otp|recovery/i;

/// A stored value with anything that looks like a secret replaced, however deep it sits. A secret is text (or a list or object of it): a yes/no or a number under such a
/// name is a setting (`legacyPortalSecrets: false`) and stays. No writer stores a secret today; this keeps a later one off the screen.
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      SECRET_NAME.test(key) && (typeof inner === "string" || (typeof inner === "object" && inner !== null)) ? HIDDEN : redact(inner),
    ]),
  );
}

/// "MEMBER_ADDED" is read as "Member added".
export function actionLabel(action: string): string {
  const words = action.replace(/_/g, " ").toLowerCase().trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : action;
}

/// A day as a date box gives it, and a real one: 2027-02-30 is not.
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

/// The instants between the start of `from` and the end of `to`, both school days. Undefined when neither is given.
export function dayRange(from?: string, to?: string, zone: string = resolveSchoolTimeZone()): { gte?: Date; lt?: Date } | undefined {
  if (!from && !to) return undefined;
  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  return {
    ...(from ? { gte: startOfSchoolDay(noon(from), zone) } : {}),
    ...(to ? { lt: startOfSchoolDay(new Date(noon(to).getTime() + 24 * 60 * 60 * 1000), zone) } : {}),
  };
}
