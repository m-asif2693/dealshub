import type { AdminFlyer } from "@/types/flyers";

/** Where a flyer applies, for staff ("All stores in Toronto", "Ontario", a store name...). */
export function flyerPlace(flyer: Pick<AdminFlyer, "scope" | "store" | "region" | "cities" | "retailer">): string {
  switch (flyer.scope) {
    case "store":
      return flyer.store?.name ?? "One store";
    case "city":
      return `All stores in ${flyer.cities.map((city) => city.name).join(", ") || "a city"}`;
    case "region":
      return `All stores in ${flyer.region?.name ?? "a province or state"}`;
    case "national":
      return `All stores in ${flyer.retailer.countryCode}`;
  }
}

/** Offers taken from a flyer, in words ("3 deals: 2 active, 1 pending review"). */
export function flyerDealSummary(counts: AdminFlyer["dealCounts"]): string {
  const total = Object.values(counts).reduce((sum, count) => sum + (count ?? 0), 0);
  if (total === 0) return "No offers taken yet";
  const parts = [
    counts.active ? `${counts.active} live` : null,
    counts.pending_review ? `${counts.pending_review} waiting for review` : null,
  ].filter(Boolean);
  return `${total} deal${total === 1 ? "" : "s"}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}`;
}
