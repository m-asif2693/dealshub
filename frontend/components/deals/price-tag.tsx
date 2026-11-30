import { Badge } from "@/components/ui/badge";
import { formatDiscount, formatMoney, formatUnitPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Deal } from "@/types/deals";

const PER_UNIT: Record<Deal["priceUnit"], string> = { item: "", kg: "/kg", lb: "/lb" };

/**
 * Sale price, regular price struck through, currency, discount and unit price (spec 26 "Deal card
 * design"). The discount badge appears only when the API computed one; it is rounded down.
 */
export function PriceTag({
  deal,
  size = "default",
  showUnitPrice = true,
  className,
}: {
  deal: Deal;
  size?: "default" | "large";
  /** Off where a table shows unit prices in their own column. */
  showUnitPrice?: boolean;
  className?: string;
}) {
  const suffix = PER_UNIT[deal.priceUnit];
  const multi = deal.promotionType === "multi_buy" && deal.multiBuyQuantity;
  return (
    <div className={cn("grid gap-1", className)}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className={cn("font-bold tracking-tight text-foreground", size === "large" ? "text-3xl" : "text-xl")}>
          {multi ? `${deal.multiBuyQuantity} for ` : ""}
          {formatMoney(deal.salePriceMinor, deal.currencyCode)}
          {suffix}
        </span>
        <span className="text-xs font-medium text-muted-foreground">{deal.currencyCode}</span>
        {deal.regularPriceMinor !== null ? (
          <span className="text-sm text-muted-foreground">
            <span className="sr-only">Regular price </span>
            <s>
              {formatMoney(deal.regularPriceMinor, deal.currencyCode)}
              {suffix}
            </s>
            {multi ? " each" : ""}
          </span>
        ) : null}
        {deal.discountPercentage !== null && deal.discountPercentage >= 1 ? (
          <Badge className="bg-deal text-deal-foreground">{formatDiscount(deal.discountPercentage)}</Badge>
        ) : null}
      </div>
      {multi ? (
        <p className="text-sm text-muted-foreground">{formatMoney(deal.effectivePriceMinor, deal.currencyCode)} each</p>
      ) : null}
      {deal.promotionType === "member_price" ? (
        <p className="text-sm font-medium text-primary">Member price{deal.conditions ? `: ${deal.conditions}` : ""}</p>
      ) : null}
      {showUnitPrice && deal.unitPrice ? <p className="text-xs text-muted-foreground">{formatUnitPrice(deal.unitPrice, deal.currencyCode)}</p> : null}
    </div>
  );
}
