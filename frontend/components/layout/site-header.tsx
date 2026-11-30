import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { AccountMenu, AccountMenuSkeleton } from "@/components/account/account-menu";
import { SiteLogo } from "./site-logo";

/**
 * Global header. `locationSlot` shows the current city on location pages, `navSlot` the city's
 * sections and `searchSlot` the city's search box (its own row on small screens). The account menu
 * (sign in, or the shopper's lists, favourites, price alerts and account) streams in per visitor.
 */
export function SiteHeader({ locationSlot, navSlot, searchSlot }: { locationSlot?: ReactNode; navSlot?: ReactNode; searchSlot?: ReactNode }) {
  return (
    // Sticky from tablet width up; on phones the header wraps to several rows, so it scrolls away.
    <header className="relative z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:sticky md:top-0">
      <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6 md:flex-nowrap md:py-0">
        <Link href="/" className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label="DealsHub home">
          <SiteLogo />
        </Link>
        {navSlot ? <div className="min-w-0">{navSlot}</div> : null}
        {searchSlot ? <div className="order-last w-full md:order-none md:ml-auto md:w-auto md:max-w-xs md:flex-1">{searchSlot}</div> : null}
        <div className={searchSlot ? "ml-auto flex min-w-0 items-center gap-2 md:ml-0" : "ml-auto flex min-w-0 items-center gap-2"}>
          {locationSlot}
          <Suspense fallback={<AccountMenuSkeleton />}>
            <AccountMenu />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
