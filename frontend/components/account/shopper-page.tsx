import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { href: "/shopping-lists", label: "Shopping lists" },
  { href: "/favorites", label: "Favourites" },
  { href: "/price-alerts", label: "Price alerts" },
  { href: "/account", label: "Account" },
] as const;

/** Frame of a signed-in shopper's page: title, section navigation, content. */
export function ShopperPage({
  title,
  description,
  current,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  current: (typeof SECTIONS)[number]["href"];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <nav aria-label="Your pages" className="-mx-1 flex gap-1 overflow-x-auto pb-2">
        {SECTIONS.map((section) => (
          <Link
            key={section.href}
            href={section.href}
            aria-current={section.href === current ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              section.href === current ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted",
            )}
          >
            {section.label}
          </Link>
        ))}
      </nav>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          {description ? <div className="mt-2 max-w-2xl text-muted-foreground">{description}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      <div className="mt-8 grid gap-8">{children}</div>
    </div>
  );
}
