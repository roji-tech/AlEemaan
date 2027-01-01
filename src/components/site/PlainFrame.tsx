import Link from "next/link";
import type { ReactNode } from "react";
import { WRAP } from "@/components/site/parts";
import { brand } from "@/lib/brand";
import { SCHOOL } from "@/schools";

/// The frame of the sign-in choice page for a school with no website of its own (task 0196): its name, which leads to the front page, and the rights line. A school with a website has the website's
/// header and footer instead (`src/app/(marketing)/(site)/layout.tsx`).
export function PlainFrame({ children }: { children: ReactNode }) {
  if (SCHOOL.website) return children;
  return (
    <div className="flex min-h-screen flex-col bg-[#f9f9f9] leading-relaxed text-[#333] [color-scheme:light]">
      <header className="bg-white shadow-[0_4px_12px_rgba(0,0,0,0.12)]">
        <div className={`${WRAP} py-4`}>
          <Link
            href="/"
            prefetch={false}
            className="inline-flex min-h-11 items-center rounded text-xl font-bold text-[#006400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2a7f4f] sm:text-2xl"
          >
            {brand.name}
          </Link>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-[#ddd] px-5 py-6 text-center text-sm text-[#555]">
        &copy; {new Date().getFullYear()} {SCHOOL.publicName}. All rights reserved.
      </footer>
    </div>
  );
}
