/** Mirrors the shopper DTOs of the API (favorites, price-tracking, shopping-lists, compare). */
import type { ProductSize, ProductSummary } from "./catalogue";
import type { Deal } from "./deals";
import type { CurrencyCode } from "./location";

export interface FavoriteProduct {
  productId: string;
  savedAt: string;
  displayName: string;
  /** null when the product is not sold in this city any more. */
  product: ProductSummary | null;
  bestOffer: Deal | null;
  offerCount: number;
}

export interface FavoriteStore {
  storeId: string;
  savedAt: string;
  name: string;
  slug: string;
  retailer: { name: string; slug: string; logoUrl: string | null };
  cityName: string | null;
  /** The store page when the store is open on DealsHub in this city. */
  path: string | null;
  available: boolean;
}

export interface Favorites {
  products: FavoriteProduct[];
  stores: FavoriteStore[];
}

export interface FavoriteIds {
  productIds: string[];
  storeIds: string[];
}

export interface PriceTracking {
  id: string;
  productId: string;
  displayName: string;
  product: ProductSummary | null;
  city: { id: string; name: string; path: string } | null;
  currencyCode: CurrencyCode;
  comparedPer: "item" | "kg";
  targetPriceMinor: number | null;
  enabled: boolean;
  bestOffer: Deal | null;
  bestPriceMinor: number | null;
  lastSeenPriceMinor: number | null;
  createdAt: string;
}

export interface PriceAlert {
  id: string;
  trackingId: string;
  reason: "target_reached" | "price_drop";
  productName: string;
  productPath: string;
  retailerName: string;
  placeLabel: string;
  currencyCode: CurrencyCode;
  comparedPer: "item" | "kg";
  priceMinor: number;
  previousPriceMinor: number | null;
  differenceMinor: number | null;
  targetPriceMinor: number | null;
  sourceUrl: string | null;
  offerEndsAt: string | null;
  read: boolean;
  createdAt: string;
}

export interface ShoppingListSummary {
  id: string;
  name: string;
  itemCount: number;
  purchasedCount: number;
  city: { id: string; name: string; path: string } | null;
  updatedAt: string;
}

export interface PricedOffer {
  dealId: string;
  retailer: { id: string; name: string; logoUrl: string | null };
  placeLabel: string;
  store: { id: string; name: string; path: string } | null;
  promotionType: string;
  priceUnit: "item" | "kg" | "lb";
  salePriceMinor: number;
  regularPriceMinor: number | null;
  multiBuyQuantity: number | null;
  title: string | null;
  conditions: string | null;
  expiresAt: string | null;
  /** The last day as printed. */
  expiryDate: string | null;
  lastVerifiedAt: string | null;
}

export interface ShoppingListItem {
  id: string;
  kind: "product" | "custom";
  productId: string | null;
  product: ProductSummary | null;
  name: string;
  quantity: number;
  unit: string | null;
  notes: string | null;
  preferredBrand: string | null;
  purchased: boolean;
  addedAt: string;
  cheapest: { costMinor: number; regularCostMinor: number | null; offer: PricedOffer } | null;
}

export interface ShoppingList extends ShoppingListSummary {
  currencyCode: CurrencyCode | null;
  items: ShoppingListItem[];
  summary: {
    totalItems: number;
    purchased: number;
    remaining: number;
    pricedRemaining: number;
    estimatedTotalMinor: number;
    savingsMinor: number;
    complete: boolean;
    unpricedItemIds: string[];
  };
}

export interface BasketLine {
  itemId: string;
  costMinor: number;
  regularCostMinor: number | null;
  offer: PricedOffer;
}

export interface Basket {
  listId: string;
  currencyCode: CurrencyCode;
  city: { id: string; name: string; path: string };
  items: { id: string; name: string; quantity: number; unit: string | null; kind: "product" | "custom" }[];
  options: { maxStores: number; preferredStoreIds: string[]; minCoveragePercent: number };
  storeBaskets: {
    stores: { id: string; name: string; path: string }[];
    retailer: { id: string; name: string; logoUrl: string | null };
    lines: BasketLine[];
    missingItemIds: string[];
    totalMinor: number;
    savingsMinor: number;
    complete: boolean;
  }[];
  plan: {
    storeBasketIndices: number[];
    lines: (BasketLine & { storeBasketIndex: number })[];
    missingItemIds: string[];
    totalMinor: number;
    savingsMinor: number;
    complete: boolean;
    coveragePercent: number;
  } | null;
  tradeOffs: { stores: number; totalMinor: number; coveragePercent: number; complete: boolean }[];
  belowMinimumCoverage: boolean;
  storeChoices: { id: string; name: string; retailerName: string }[];
}

export interface ComparedProduct {
  product: ProductSummary;
  size: ProductSize | null;
  role: "reference" | "alternative";
  bestOffer: Deal | null;
  offerCount: number;
  unitGroup: "100 g" | "100 mL" | "item" | null;
  cheapestPerUnit: boolean;
}

export interface Comparison {
  currencyCode: CurrencyCode;
  products: ComparedProduct[];
  missingSlugs: string[];
}
