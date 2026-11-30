"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/admin/matching", label: "Possible duplicates", exact: true },
  { href: "/admin/matching/listings", label: "Collected listings", exact: false },
  { href: "/admin/matching/brands", label: "Brand spellings", exact: false },
  { href: "/admin/matching/check", label: "Match checker", exact: false },
] as const;

/** Sections of product matching (duplicates in the catalogue, collected listings, aliases, checker). */
export function MatchingNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Matching" className="flex flex-wrap gap-1 border-b">
      {LINKS.map(({ href, label, exact }) => {
        const active = exact ? pathname === href || (pathname.startsWith(`${href}/`) && !LINKS.some((l) => l.href !== href && pathname.startsWith(l.href))) : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
