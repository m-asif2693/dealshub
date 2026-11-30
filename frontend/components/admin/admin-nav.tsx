"use client";

import { DatabaseZapIcon, FolderTreeIcon, GitCompareIcon, LayoutDashboardIcon, NewspaperIcon, PackageIcon, StoreIcon, TagsIcon, UserRoundIcon, WarehouseIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboardIcon, exact: true },
  { href: "/admin/deals", label: "Deals", icon: TagsIcon, exact: false },
  { href: "/admin/flyers", label: "Flyers", icon: NewspaperIcon, exact: false },
  { href: "/admin/retailers", label: "Retailers", icon: WarehouseIcon, exact: false },
  { href: "/admin/stores", label: "Stores", icon: StoreIcon, exact: false },
  { href: "/admin/categories", label: "Categories", icon: FolderTreeIcon, exact: false },
  { href: "/admin/products", label: "Products", icon: PackageIcon, exact: false },
  { href: "/admin/matching", label: "Matching", icon: GitCompareIcon, exact: false },
  { href: "/admin/sources", label: "Sources", icon: DatabaseZapIcon, exact: false },
  { href: "/admin/account", label: "Account", icon: UserRoundIcon, exact: false },
] as const;

/** Admin sections. Only sections that exist are listed; more arrive with each phase. */
export function AdminNav({ orientation = "vertical" }: { orientation?: "vertical" | "horizontal" }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin">
      <ul className={cn("flex gap-1", orientation === "vertical" ? "flex-col" : "flex-row overflow-x-auto")}>
        {LINKS.map(({ href, label, icon: Icon, exact }) => {
          const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
