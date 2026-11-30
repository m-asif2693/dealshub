import type { AdminDeal } from "@/types/admin";
import type { Deal, PriceHistory, ProductOffers } from "@/types/deals";
import { productSummary } from "./catalogue";

/** Test fixtures only (never shown anywhere): prices and stores are invented for unit tests. */
export const saleDeal: Deal = {
  id: "64b7f0c2a1b2c3d4e5f6d001",
  promotionType: "sale",
  priceUnit: "item",
  currencyCode: "CAD",
  regularPriceMinor: 549,
  salePriceMinor: 399,
  multiBuyQuantity: null,
  effectivePriceMinor: 399,
  discountPercentage: 27.32,
  savingsMinor: 150,
  unitPrice: { amount: "0.200", per: "100 mL" },
  title: "Weekly flyer special",
  description: null,
  conditions: null,
  startDate: "2026-11-25",
  expiryDate: "2026-12-01",
  startsAt: "2026-11-25T05:00:00.000Z",
  expiresAt: "2026-12-02T05:00:00.000Z",
  timezone: "America/Toronto",
  lastVerifiedAt: "2026-11-26T15:00:00.000Z",
  scope: "store",
  placeLabel: "Test Grocer Queen West",
  product: productSummary,
  retailer: { id: "64b7f0c2a1b2c3d4e5f6a001", slug: "test-grocer", name: "Test Grocer", logoUrl: null },
  store: { id: "64b7f0c2a1b2c3d4e5f6b001", slug: "test-grocer-queen-west", name: "Test Grocer Queen West", path: "/ca/ontario/toronto/stores/test-grocer-queen-west" },
};

export const multiBuyDeal: Deal = {
  ...saleDeal,
  id: "64b7f0c2a1b2c3d4e5f6d002",
  promotionType: "multi_buy",
  regularPriceMinor: 349,
  salePriceMinor: 500,
  multiBuyQuantity: 2,
  effectivePriceMinor: 250,
  discountPercentage: 28.37,
  savingsMinor: 99,
  unitPrice: { amount: "0.125", per: "100 mL" },
  title: null,
  scope: "city",
  placeLabel: "All Other Market stores in Toronto",
  retailer: { id: "64b7f0c2a1b2c3d4e5f6a002", slug: "other-market", name: "Other Market", logoUrl: null },
  store: null,
};

export const memberDeal: Deal = {
  ...saleDeal,
  id: "64b7f0c2a1b2c3d4e5f6d003",
  promotionType: "member_price",
  regularPriceMinor: null,
  salePriceMinor: 349,
  effectivePriceMinor: 349,
  discountPercentage: null,
  savingsMinor: null,
  conditions: "Loyalty card members",
  expiryDate: null,
  expiresAt: null,
  lastVerifiedAt: null,
};

export const offers: ProductOffers = {
  currencyCode: "CAD",
  offers: [multiBuyDeal, saleDeal],
  memberOffers: [memberDeal],
  lowest: { dealId: multiBuyDeal.id, comparablePriceMinor: 250 },
  highest: { dealId: saleDeal.id, comparablePriceMinor: 399 },
  spreadMinor: 149,
  comparedPer: "item",
};

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.UTC(2026, 10, 1, 15) + days * DAY).toISOString();
const point = (days: number, price: number) => ({
  observedAt: at(days),
  comparablePriceMinor: price,
  regularPriceMinor: 549,
  promotionType: "sale" as const,
  validFrom: null,
  validUntil: null,
});

export const priceHistory: PriceHistory = {
  currencyCode: "CAD",
  comparedPer: "item",
  series: [
    {
      retailer: { id: "64b7f0c2a1b2c3d4e5f6a001", name: "Test Grocer" },
      store: { id: "64b7f0c2a1b2c3d4e5f6b001", name: "Queen West" },
      scope: "store",
      // Days 0 and 5 are joined; day 20 follows a gap of more than 8 days.
      points: [point(0, 449), point(5, 399), point(20, 429)],
    },
    {
      retailer: { id: "64b7f0c2a1b2c3d4e5f6a002", name: "Other Market" },
      store: null,
      scope: "city",
      points: [point(2, 379), point(6, 389)],
    },
  ],
  coverage: { observations: 5, from: at(0), to: at(20), distinctDays: 5, retailers: 2, sufficient: true },
};

export const thinHistory: PriceHistory = {
  ...priceHistory,
  series: [{ ...priceHistory.series[0]!, points: [point(0, 449)] }],
  coverage: { observations: 1, from: at(0), to: at(0), distinctDays: 1, retailers: 1, sufficient: false },
};

export const adminDeal: AdminDeal = {
  id: saleDeal.id,
  status: "active",
  availableActions: ["reject", "verify", "mark_unverified", "expire"],
  product: { id: productSummary.id, displayName: "Natrel 2% Milk", slug: productSummary.slug, size: "2 L", soldBy: "package", visible: true },
  retailer: { id: saleDeal.retailer.id, name: "Test Grocer", countryCode: "CA", enabled: true, archived: false },
  store: { id: saleDeal.store!.id, name: "Test Grocer Queen West", enabled: true, archived: false },
  scope: "store",
  region: { id: "r1", name: "Ontario" },
  cities: [{ id: "64b7f0c2a1b2c3d4e5f60001", name: "Toronto" }],
  currencyCode: "CAD",
  timezone: "America/Toronto",
  promotionType: "sale",
  priceUnit: "item",
  regularPriceMinor: 549,
  salePriceMinor: 399,
  multiBuyQuantity: null,
  effectivePriceMinor: 399,
  discountPercentage: 27.32,
  savingsMinor: 150,
  unitPrice: saleDeal.unitPrice,
  title: "Weekly flyer special",
  description: null,
  conditions: null,
  startDate: "2026-11-25",
  expiryDate: "2026-12-01",
  startsAt: saleDeal.startsAt,
  expiresAt: saleDeal.expiresAt,
  running: true,
  source: { type: "manual", sourceId: null, sourceName: null, syncRunId: null, externalId: null, sourceUrl: "https://www.example.com/flyer", note: null, flyer: null },
  lastVerifiedAt: saleDeal.lastVerifiedAt,
  verifiedBy: { id: "u1", name: "Data Reviewer" },
  publishedAt: "2026-11-25T16:00:00.000Z",
  rejectionReason: null,
  statusHistory: [
    { status: "pending_review", at: "2026-11-25T15:00:00.000Z", by: { id: "u2", name: "Admin" }, note: null },
    { status: "active", at: "2026-11-25T16:00:00.000Z", by: { id: "u1", name: "Data Reviewer" }, note: null },
  ],
  publiclyVisible: true,
  hiddenReasons: [],
  publicPath: productSummary.path,
  createdAt: "2026-11-25T15:00:00.000Z",
  updatedAt: "2026-11-25T16:00:00.000Z",
};
