import { model, Schema, type Types } from 'mongoose';
import { type CurrencyCode, SUPPORTED_CURRENCY_CODES } from '../../utils/money';
import { SOLD_BY, type SoldBy } from '../products/product.model';
import {
  DEAL_SCOPES,
  DEAL_STATUSES,
  type DealScope,
  type DealStatus,
  PRICE_UNITS,
  type PriceUnit,
  PROMOTION_TYPES,
  type PromotionType,
} from './deal-rules';

/**
 * Product fields copied onto the deal so listings can filter and sort without joins. Kept in sync
 * by the catalogue (product edits, archive/restore, merges, category moves).
 */
export interface DealProductFacets {
  name: string;
  brand: string | null;
  brandKey: string | null;
  categoryId: Types.ObjectId;
  subcategoryId: Types.ObjectId | null;
  soldBy: SoldBy;
  countryCodes: string[];
  searchTokens: string[];
  /** Enabled, not archived, not merged. */
  visible: boolean;
}

export interface DealStatusChange {
  status: DealStatus;
  at: Date;
  /** null for automatic changes (expiry and staleness jobs). */
  by: Types.ObjectId | null;
  note: string | null;
}

/** manual: entered by staff; collected: sent by a collector for an approved source (Phase 5). */
export const DEAL_SOURCE_TYPES = ['manual', 'collected'] as const;
export type DealSourceType = (typeof DEAL_SOURCE_TYPES)[number];

export interface DealSource {
  type: DealSourceType;
  /** The data source (collected deals). */
  sourceId: Types.ObjectId | null;
  /** The collection run that created the deal. */
  syncRunId: Types.ObjectId | null;
  /** The offer's id at the source; a newer price for the same id replaces this deal. */
  externalId: string | null;
  sourceUrl: string | null;
  note: string | null;
  /** The weekly flyer the offer was taken from (spec 11.3: keep the original flyer reference). */
  flyerId: Types.ObjectId | null;
  /** Its page in that flyer, when known. */
  flyerPage: number | null;
}

/** A promotional price for a catalogue product at a retailer, store or area, for a period (spec 6). */
export interface DealAttrs {
  productId: Types.ObjectId;
  retailerId: Types.ObjectId;
  /** Set only for store-specific offers. */
  storeId: Types.ObjectId | null;
  scope: DealScope;
  countryId: Types.ObjectId;
  countryCode: string;
  /** Province/state for store, city and region scopes. */
  regionId: Types.ObjectId | null;
  /** Every city where the offer applies (store: its city; region/national: the cities at the time of saving). */
  cityIds: Types.ObjectId[];
  /** Always the retailer's country currency; never accepted from input. */
  currencyCode: CurrencyCode;
  /** Time zone the dates were entered in (the store's, else the city's or the country's default). */
  timezone: string;
  promotionType: PromotionType;
  priceUnit: PriceUnit;
  regularPriceMinor: number | null;
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  effectivePriceMinor: number;
  discountPercentage: number | null;
  savingsMinor: number | null;
  title: string | null;
  description: string | null;
  /** e.g. "Limit 4", "PC Optimum members only". Required for member prices. */
  conditions: string | null;
  /** Calendar dates as entered (local to `timezone`); null = not stated. */
  startDate: string | null;
  expiryDate: string | null;
  startsAt: Date | null;
  /** Exclusive end: 00:00 the day after `expiryDate`. */
  expiresAt: Date | null;
  status: DealStatus;
  statusHistory: DealStatusChange[];
  source: DealSource;
  lastVerifiedAt: Date | null;
  verifiedBy: Types.ObjectId | null;
  /** First time the deal went live (for "recently added"). */
  publishedAt: Date | null;
  rejectionReason: string | null;
  product: DealProductFacets;
  /** Null for rejected deals so the same offer can be entered again. */
  dedupeKey: string | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DealRecord = DealAttrs & { _id: Types.ObjectId };

const facetsSchema = new Schema<DealProductFacets>(
  {
    name: { type: String, required: true },
    brand: { type: String, default: null },
    brandKey: { type: String, default: null },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    subcategoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    soldBy: { type: String, required: true, enum: SOLD_BY },
    countryCodes: { type: [String], default: [] },
    searchTokens: { type: [String], default: [] },
    visible: { type: Boolean, required: true },
  },
  { _id: false },
);

const statusChangeSchema = new Schema<DealStatusChange>(
  {
    status: { type: String, required: true, enum: DEAL_STATUSES },
    at: { type: Date, required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, default: null, maxlength: 500 },
  },
  { _id: false },
);

const dealSchema = new Schema<DealAttrs>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    retailerId: { type: Schema.Types.ObjectId, ref: 'Retailer', required: true },
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', default: null },
    scope: { type: String, required: true, enum: DEAL_SCOPES },
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    countryCode: { type: String, required: true, match: /^[A-Z]{2}$/ },
    regionId: { type: Schema.Types.ObjectId, ref: 'Region', default: null },
    cityIds: { type: [{ type: Schema.Types.ObjectId, ref: 'City' }], default: [] },
    currencyCode: { type: String, required: true, enum: [...SUPPORTED_CURRENCY_CODES] },
    timezone: { type: String, required: true, maxlength: 64 },
    promotionType: { type: String, required: true, enum: PROMOTION_TYPES },
    priceUnit: { type: String, required: true, enum: PRICE_UNITS, default: 'item' },
    regularPriceMinor: { type: Number, default: null, min: 1 },
    salePriceMinor: { type: Number, required: true, min: 1 },
    multiBuyQuantity: { type: Number, default: null, min: 2 },
    effectivePriceMinor: { type: Number, required: true, min: 1 },
    discountPercentage: { type: Number, default: null, min: 0, max: 100 },
    savingsMinor: { type: Number, default: null, min: 0 },
    title: { type: String, default: null, trim: true, maxlength: 120 },
    description: { type: String, default: null, trim: true, maxlength: 1000 },
    conditions: { type: String, default: null, trim: true, maxlength: 200 },
    startDate: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
    expiryDate: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    status: { type: String, required: true, enum: DEAL_STATUSES, default: 'pending_review' },
    statusHistory: { type: [statusChangeSchema], default: [] },
    source: {
      type: new Schema(
        {
          type: { type: String, required: true, enum: DEAL_SOURCE_TYPES, default: 'manual' },
          sourceId: { type: Schema.Types.ObjectId, ref: 'Source', default: null },
          syncRunId: { type: Schema.Types.ObjectId, ref: 'SyncRun', default: null },
          externalId: { type: String, default: null, maxlength: 200 },
          sourceUrl: { type: String, default: null, maxlength: 2048 },
          note: { type: String, default: null, maxlength: 500 },
          flyerId: { type: Schema.Types.ObjectId, ref: 'Flyer', default: null },
          flyerPage: { type: Number, default: null, min: 1, max: 500 },
        },
        { _id: false },
      ),
      required: true,
    },
    lastVerifiedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    publishedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: null, maxlength: 500 },
    product: { type: facetsSchema, required: true },
    dedupeKey: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'deals' },
);

// Public listings: a city's live deals, by the supported sort orders.
dealSchema.index({ cityIds: 1, status: 1, expiresAt: 1 });
dealSchema.index({ cityIds: 1, status: 1, effectivePriceMinor: 1 });
dealSchema.index({ cityIds: 1, status: 1, discountPercentage: -1 });
dealSchema.index({ cityIds: 1, status: 1, publishedAt: -1 });
// Product page offers and catalogue upkeep.
dealSchema.index({ productId: 1, status: 1 });
dealSchema.index({ retailerId: 1, status: 1 });
dealSchema.index({ storeId: 1, status: 1 });
dealSchema.index({ 'product.subcategoryId': 1 });
dealSchema.index({ 'product.categoryId': 1 });
// Lifecycle jobs and the admin queue.
dealSchema.index({ status: 1, expiresAt: 1 });
dealSchema.index({ status: 1, lastVerifiedAt: 1 });
dealSchema.index({ status: 1, updatedAt: -1 });
// Collected offers: a newer price for the same offer id replaces the earlier deal; per-source staleness.
dealSchema.index({ 'source.sourceId': 1, 'source.externalId': 1, status: 1 });
// Offers taken from a flyer ("in this flyer").
dealSchema.index({ 'source.flyerId': 1, status: 1 }, { partialFilterExpression: { 'source.flyerId': { $type: 'objectId' } } });
dealSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } }, name: 'dedupeKey_unique' });

export const DealModel = model<DealAttrs>('Deal', dealSchema);

/**
 * A verified price at a point in time (spec 12.2). Recorded whenever a deal is published or
 * re-verified; price history is built only from these records, never interpolated.
 */
export interface PriceObservationAttrs {
  dealId: Types.ObjectId;
  productId: Types.ObjectId;
  retailerId: Types.ObjectId;
  storeId: Types.ObjectId | null;
  scope: DealScope;
  cityIds: Types.ObjectId[];
  currencyCode: CurrencyCode;
  promotionType: PromotionType;
  priceUnit: PriceUnit;
  effectivePriceMinor: number;
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  regularPriceMinor: number | null;
  startsAt: Date | null;
  expiresAt: Date | null;
  observedAt: Date;
  observedBy: Types.ObjectId | null;
}

export type PriceObservationRecord = PriceObservationAttrs & { _id: Types.ObjectId };

const priceObservationSchema = new Schema<PriceObservationAttrs>(
  {
    dealId: { type: Schema.Types.ObjectId, ref: 'Deal', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    retailerId: { type: Schema.Types.ObjectId, ref: 'Retailer', required: true },
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', default: null },
    scope: { type: String, required: true, enum: DEAL_SCOPES },
    cityIds: { type: [{ type: Schema.Types.ObjectId, ref: 'City' }], default: [] },
    currencyCode: { type: String, required: true, enum: [...SUPPORTED_CURRENCY_CODES] },
    promotionType: { type: String, required: true, enum: PROMOTION_TYPES },
    priceUnit: { type: String, required: true, enum: PRICE_UNITS },
    effectivePriceMinor: { type: Number, required: true, min: 1 },
    salePriceMinor: { type: Number, required: true, min: 1 },
    multiBuyQuantity: { type: Number, default: null },
    regularPriceMinor: { type: Number, default: null },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    observedAt: { type: Date, required: true },
    observedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { collection: 'priceObservations' },
);

priceObservationSchema.index({ productId: 1, cityIds: 1, observedAt: -1 });
priceObservationSchema.index({ dealId: 1, observedAt: -1 });

export const PriceObservationModel = model<PriceObservationAttrs>('PriceObservation', priceObservationSchema);
