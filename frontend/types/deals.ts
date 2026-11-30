/** Mirrors the deal, offer, price-history and search DTOs of the API (backend/src/modules/deals|search). */
import type { ProductSummary } from "./catalogue";
import type { CurrencyCode } from "./location";
import type { Retailer, RetailerWithStoreCount, Store } from "./store";

export type PromotionType = "sale" | "multi_buy" | "member_price";
export type PriceUnit = "item" | "kg" | "lb";
export type DealScope = "store" | "city" | "region" | "national";
export type DealStatus = "pending_review" | "active" | "expired" | "stale" | "unverified" | "rejected";
export type DealAction = "approve" | "reject" | "verify" | "mark_unverified" | "expire";

export const PROMOTION_LABELS: Record<PromotionType, string> = {
  sale: "Sale price",
  multi_buy: "Multi-buy",
  member_price: "Member price",
};

export const DEAL_STATUS_LABELS: Record<DealStatus, string> = {
  pending_review: "Pending review",
  active: "Active",
  expired: "Expired",
  stale: "Stale",
  unverified: "Unverified",
  rejected: "Rejected",
};

export const DEAL_SCOPE_LABELS: Record<DealScope, string> = {
  store: "One store",
  city: "All the retailer's stores in a city",
  region: "All the retailer's stores in a province or state",
  national: "All the retailer's stores in the country",
};

export interface UnitPrice {
  /** Price per `per`, in major units with 3 decimals ("0.199"). */
  amount: string;
  per: "100 g" | "100 mL" | "item";
}

/** A live offer (deal card, product offers, search results). */
export interface Deal {
  id: string;
  promotionType: PromotionType;
  priceUnit: PriceUnit;
  currencyCode: CurrencyCode;
  regularPriceMinor: number | null;
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  effectivePriceMinor: number;
  discountPercentage: number | null;
  savingsMinor: number | null;
  unitPrice: UnitPrice | null;
  title: string | null;
  description: string | null;
  conditions: string | null;
  startDate: string | null;
  expiryDate: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  timezone: string;
  lastVerifiedAt: string | null;
  scope: DealScope;
  placeLabel: string;
  product: ProductSummary;
  retailer: Pick<Retailer, "id" | "slug" | "name" | "logoUrl">;
  store: { id: string; slug: string; name: string; path: string } | null;
}

export interface DealFacets {
  retailers: { slug: string; name: string; count: number }[];
  categories: { slug: string; name: string; count: number; subcategories: { slug: string; name: string; count: number }[] }[];
  brands: { key: string; brand: string; count: number }[];
  stores: { slug: string; name: string; retailerName: string }[];
}

export interface ProductOffers {
  currencyCode: CurrencyCode;
  offers: Deal[];
  memberOffers: Deal[];
  lowest: { dealId: string; comparablePriceMinor: number } | null;
  highest: { dealId: string; comparablePriceMinor: number } | null;
  spreadMinor: number | null;
  comparedPer: "item" | "kg";
}

export interface PriceHistory {
  currencyCode: CurrencyCode;
  comparedPer: "item" | "kg";
  series: {
    retailer: { id: string; name: string };
    store: { id: string; name: string } | null;
    scope: DealScope;
    points: {
      observedAt: string;
      comparablePriceMinor: number;
      regularPriceMinor: number | null;
      promotionType: PromotionType;
      validFrom: string | null;
      validUntil: string | null;
    }[];
  }[];
  coverage: { observations: number; from: string | null; to: string | null; distinctDays: number; retailers: number; sufficient: boolean };
}

export interface SearchResult {
  query: string;
  products: { product: ProductSummary; bestOffer: Deal | null; offerCount: number }[];
  retailers: RetailerWithStoreCount[];
  stores: Store[];
}

export interface Suggestion {
  type: "product" | "category";
  label: string;
  detail: string | null;
  path: string;
}

export const DEAL_SORTS = [
  { value: "discount_desc", label: "Highest discount" },
  { value: "price_asc", label: "Lowest price" },
  { value: "newest", label: "Newest" },
  { value: "expiring_soon", label: "Ending soon" },
  { value: "name_asc", label: "Name (A–Z)" },
] as const;
export type DealSort = (typeof DEAL_SORTS)[number]["value"];
