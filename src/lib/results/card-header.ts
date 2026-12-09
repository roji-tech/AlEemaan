import { DEFAULT_SCHOOL_NAME } from "@/lib/settings/school-defaults";

// What the top of a report card says (task 0173). The words come from the branch's school details (Settings > School details: "School name on report cards", Address, Motto), which a branch may set
// for itself and otherwise takes from the school's. A school that has not filled them in used to print the generic school name twice ("AL-EEMAN" and then "AL-EEMAAN SCHOOLS") and no address or
// motto at all, which is not what the school's printed cards say. So when a detail is still empty, the card prints what the school's own paper cards print; once the school sets its own, that is
// what the card prints. Pure: the browser draws the card and the server never needs it.

/// The school's printed card headers: one for the nursery and primary cards, one for the secondary ones, and the address and motto they share.
export const PAPER_HEADER = {
  primary: "Al-Eeman Nursery and Primary School",
  secondary: "Al-Eeman School of Science and Arabic Studies",
  address: "Kamjat Bus-Stop, Opeyemi Street, Off Gbagi Market, New Ife Road, Ibadan.",
  motto: "Second to none",
} as const;

export type CardHeader = { name: string; address: string; motto: string };

const same = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/// The name, address and motto to print. `primary`: a nursery or primary card (else a secondary one). The generic school name (what an unnamed school has) is not a header, so it gives way to the paper one.
export function cardHeader(school: { name: string; address: string | null; motto: string | null }, primary: boolean): CardHeader {
  const named = school.name.trim() !== "" && !same(school.name, DEFAULT_SCHOOL_NAME);
  return {
    name: named ? school.name.trim() : primary ? PAPER_HEADER.primary : PAPER_HEADER.secondary,
    address: school.address?.trim() || PAPER_HEADER.address,
    motto: school.motto?.trim() || PAPER_HEADER.motto,
  };
}

/// The big word and the rest of the name on a nursery or primary card ("AL-EEMAN" then "Nursery and Primary School"). The school's name, spelled either way ("Eeman" or "Eemaan"), is the big word;
/// a name that does not start with it keeps the whole name as the rest under the school's "Al-Eeman".
export function splitBrand(name: string): { brand: string; rest: string } {
  const m = /^\s*(al[-\s]?e+maa?n)\b[\s.,-]*/i.exec(name);
  return { brand: (m ? m[1] : "Al-Eeman").toUpperCase(), rest: m ? name.slice(m[0].length) : name };
}
