import { formatCalendarDate, formatDiscount, formatMoney } from "@/lib/format";
import type { AdminDeal } from "@/types/admin";

/** Where a deal applies, in words ("Queen West", "All No Frills stores in Toronto"). */
export function dealPlace(deal: Pick<AdminDeal, "scope" | "retailer" | "store" | "region" | "cities">): string {
  switch (deal.scope) {
    case "store":
      return deal.store?.name ?? "A store no longer listed";
    case "city":
      return `All ${deal.retailer.name} stores in ${deal.cities[0]?.name ?? "the city"}`;
    case "region":
      return `${deal.retailer.name} stores in ${deal.region?.name ?? "the region"}`;
    case "national":
      return `${deal.retailer.name} stores nationwide (${deal.cities.length} ${deal.cities.length === 1 ? "city" : "cities"})`;
  }
}

/** "$3.99", "2 for $5.00 ($2.50 each)", "$1.50/kg". */
export function dealPrice(deal: Pick<AdminDeal, "promotionType" | "multiBuyQuantity" | "salePriceMinor" | "effectivePriceMinor" | "priceUnit" | "currencyCode">): string {
  const per = deal.priceUnit === "item" ? "" : `/${deal.priceUnit}`;
  if (deal.promotionType === "multi_buy" && deal.multiBuyQuantity) {
    return `${deal.multiBuyQuantity} for ${formatMoney(deal.salePriceMinor, deal.currencyCode)} (${formatMoney(deal.effectivePriceMinor, deal.currencyCode)} each)`;
  }
  return `${formatMoney(deal.salePriceMinor, deal.currencyCode)}${per}`;
}

/** "Regular $5.49 · 27% off", or null when the source gave no regular price. */
export function dealSaving(deal: Pick<AdminDeal, "regularPriceMinor" | "discountPercentage" | "priceUnit" | "currencyCode">): string | null {
  if (deal.regularPriceMinor === null) return null;
  const per = deal.priceUnit === "item" ? "" : `/${deal.priceUnit}`;
  const regular = `Regular ${formatMoney(deal.regularPriceMinor, deal.currencyCode)}${per}`;
  return deal.discountPercentage !== null && deal.discountPercentage >= 1 ? `${regular} · ${formatDiscount(deal.discountPercentage)}` : regular;
}

/** "Nov 25 – Dec 1, 2026", "Until Dec 1, 2026", "Dates not stated". */
export function dealDates(deal: Pick<AdminDeal, "startDate" | "expiryDate">): string {
  const start = deal.startDate ? formatCalendarDate(deal.startDate, "en-CA", !deal.expiryDate) : null;
  const end = deal.expiryDate ? formatCalendarDate(deal.expiryDate, "en-CA", true) : null;
  if (start && end) return `${start} – ${end}`;
  if (end) return `Until ${end}`;
  if (start) return `From ${start} (end not stated)`;
  return "Dates not stated";
}
