"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ArabicText } from "@/components/ui/ArabicText";
import type { NameOrder } from "@/lib/names/arabic-first";

// A name's two forms, in the order the school or the branch chose (task 0201). A screen places `Lead` where the name goes and `Second` where its Arabic form went: with the choice off
// they are exactly that; with it on they change places. A name with no Arabic form is not affected.

const Order = createContext<NameOrder>({ school: false, branches: {} });

export function NameOrderProvider({ order, children }: { order: NameOrder; children: ReactNode }) {
  return <Order.Provider value={order}>{children}</Order.Provider>;
}

/// Does Arabic lead in this branch? Without a branch (the school's subject catalogue), the school's choice.
export function useArabicLeads(branchId?: string | null): boolean {
  const order = useContext(Order);
  return (branchId ? order.branches[branchId] : undefined) ?? order.school;
}

type Props = { english: ReactNode; arabic: string | null | undefined; branchId?: string | null; className?: string };

export function Lead({ english, arabic, branchId }: Omit<Props, "className">) {
  const leads = useArabicLeads(branchId);
  return leads && arabic ? <ArabicText value={arabic} /> : <>{english}</>;
}

export function Second({ english, arabic, branchId, className }: Props) {
  const leads = useArabicLeads(branchId);
  if (!arabic) return null;
  return leads ? <span className={className}>{english}</span> : <ArabicText value={arabic} className={className} />;
}
