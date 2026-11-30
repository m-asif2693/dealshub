import { CalendarClockIcon, ShieldCheckIcon } from "lucide-react";
import Link from "next/link";
import { ProductImage } from "@/components/catalogue/product-image";
import { PriceTag } from "@/components/deals/price-tag";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { formatCalendarDate, formatShortDate } from "@/lib/format";
import type { Deal } from "@/types/deals";

/** When the offer runs, in words; unknown stays unknown. `upcoming` offers show their start date. */
export function expiryLabel(deal: Pick<Deal, "expiryDate" | "startDate">, upcoming = false): string {
  if (upcoming && deal.startDate) return `Starts ${formatCalendarDate(deal.startDate)}`;
  return deal.expiryDate ? `Ends ${formatCalendarDate(deal.expiryDate)}` : "End date not stated";
}

/**
 * A deal card (spec 10.1): photo, brand and name, retailer and store, prices, discount, expiry and
 * when the price was last verified. Links to the product page with every store's price.
 */
export function DealCard({ deal, upcoming = false }: { deal: Deal; upcoming?: boolean }) {
  return (
    <article className="flex h-full flex-col gap-3 rounded-xl border bg-card p-3">
      <Link href={deal.product.path} className="group grid gap-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <ProductImage image={deal.product.image} alt={deal.product.displayName} fallbackIcon={(deal.product.subcategory ?? deal.product.category).icon} />
        <span className="grid gap-0.5">
          {deal.product.brand ? <span className="text-xs font-medium text-muted-foreground uppercase">{deal.product.brand}</span> : null}
          <span className="font-medium leading-snug group-hover:underline group-hover:underline-offset-4">{deal.product.name}</span>
          {deal.product.size ? <span className="text-sm text-muted-foreground">{deal.product.size.display}</span> : null}
        </span>
      </Link>
      <PriceTag deal={deal} />
      {deal.title ? <p className="text-sm font-medium">{deal.title}</p> : null}
      <div className="mt-auto grid gap-1.5 border-t pt-3 text-xs text-muted-foreground">
        <p className="flex items-center gap-2">
          <RetailerMark name={deal.retailer.name} logoUrl={deal.retailer.logoUrl} className="size-6 rounded text-[0.6rem]" />
          <span className="min-w-0">
            <span className="font-medium text-foreground">{deal.retailer.name}</span>
            {deal.store ? (
              <>
                {" · "}
                <Link href={deal.store.path} className="underline-offset-4 hover:underline">
                  {deal.store.name}
                </Link>
              </>
            ) : (
              <span className="block">{deal.placeLabel}</span>
            )}
          </span>
        </p>
        <p className="flex items-center gap-1.5">
          <CalendarClockIcon className="size-3.5 shrink-0" aria-hidden />
          {expiryLabel(deal, upcoming)}
        </p>
        {deal.lastVerifiedAt ? (
          <p className="flex items-center gap-1.5">
            <ShieldCheckIcon className="size-3.5 shrink-0" aria-hidden />
            Verified {formatShortDate(deal.lastVerifiedAt, deal.timezone)}
          </p>
        ) : null}
      </div>
    </article>
  );
}
