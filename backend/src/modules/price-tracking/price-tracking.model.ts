import { model, Schema, type Types } from 'mongoose';
import { type CurrencyCode, SUPPORTED_CURRENCY_CODES } from '../../utils/money';

/**
 * A shopper tracks a product's price in one city (spec 15.3), optionally with a target price.
 * Prices are "comparable" prices: per item, or per kg for products sold by weight.
 */
export interface PriceTrackingAttrs {
  userId: Types.ObjectId;
  productId: Types.ObjectId;
  cityId: Types.ObjectId;
  currencyCode: CurrencyCode;
  /** null: alert on any drop below the previous verified best price. */
  targetPriceMinor: number | null;
  enabled: boolean;
  /** The best verified price at the last evaluation (the "previous verified price" of an alert). */
  lastSeenPriceMinor: number | null;
  /** The price of the last alert; no new alert until the price goes lower (reset when it rises above). */
  lastAlertPriceMinor: number | null;
  lastEvaluatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PriceTrackingRecord = PriceTrackingAttrs & { _id: Types.ObjectId };

const trackingSchema = new Schema<PriceTrackingAttrs>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    cityId: { type: Schema.Types.ObjectId, ref: 'City', required: true },
    currencyCode: { type: String, required: true, enum: [...SUPPORTED_CURRENCY_CODES] },
    targetPriceMinor: { type: Number, default: null, min: 1 },
    enabled: { type: Boolean, required: true, default: true },
    lastSeenPriceMinor: { type: Number, default: null },
    lastAlertPriceMinor: { type: Number, default: null },
    lastEvaluatedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'priceTrackings' },
);

trackingSchema.index({ userId: 1, productId: 1, cityId: 1 }, { unique: true });
trackingSchema.index({ enabled: 1, cityId: 1, productId: 1 });
trackingSchema.index({ productId: 1 });

export const PriceTrackingModel = model<PriceTrackingAttrs>('PriceTracking', trackingSchema);

export const PRICE_ALERT_REASONS = ['target_reached', 'price_drop'] as const;
export type PriceAlertReason = (typeof PRICE_ALERT_REASONS)[number];

/**
 * A verified price that met a tracking (spec 15.3): the new price, the previous verified price,
 * the difference and the source. A snapshot, so it stays readable after the offer ends. Phase 8
 * delivers these as push and email notifications.
 */
export interface PriceAlertAttrs {
  userId: Types.ObjectId;
  trackingId: Types.ObjectId;
  productId: Types.ObjectId;
  cityId: Types.ObjectId;
  dealId: Types.ObjectId;
  reason: PriceAlertReason;
  currencyCode: CurrencyCode;
  comparedPer: 'item' | 'kg';
  priceMinor: number;
  previousPriceMinor: number | null;
  /** previous − new (positive = cheaper); null without a previous price. */
  differenceMinor: number | null;
  targetPriceMinor: number | null;
  productName: string;
  retailerName: string;
  placeLabel: string;
  /** Where the offer was published (the deal's source link), when known. */
  sourceUrl: string | null;
  /** The product page in the tracked city. */
  productPath: string;
  offerEndsAt: Date | null;
  readAt: Date | null;
  createdAt: Date;
}

export type PriceAlertRecord = PriceAlertAttrs & { _id: Types.ObjectId };

const alertSchema = new Schema<PriceAlertAttrs>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    trackingId: { type: Schema.Types.ObjectId, ref: 'PriceTracking', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    cityId: { type: Schema.Types.ObjectId, ref: 'City', required: true },
    dealId: { type: Schema.Types.ObjectId, ref: 'Deal', required: true },
    reason: { type: String, required: true, enum: PRICE_ALERT_REASONS },
    currencyCode: { type: String, required: true, enum: [...SUPPORTED_CURRENCY_CODES] },
    comparedPer: { type: String, required: true, enum: ['item', 'kg'] },
    priceMinor: { type: Number, required: true, min: 1 },
    previousPriceMinor: { type: Number, default: null },
    differenceMinor: { type: Number, default: null },
    targetPriceMinor: { type: Number, default: null },
    productName: { type: String, required: true, maxlength: 300 },
    retailerName: { type: String, required: true, maxlength: 120 },
    placeLabel: { type: String, required: true, maxlength: 300 },
    sourceUrl: { type: String, default: null, maxlength: 2048 },
    productPath: { type: String, required: true, maxlength: 300 },
    offerEndsAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
    createdAt: { type: Date, required: true },
  },
  { collection: 'priceAlerts' },
);

alertSchema.index({ userId: 1, createdAt: -1 });
alertSchema.index({ userId: 1, readAt: 1 });
alertSchema.index({ trackingId: 1 });
// Alerts are kept for a year.
alertSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 3600, name: 'createdAt_ttl' });

export const PriceAlertModel = model<PriceAlertAttrs>('PriceAlert', alertSchema);

export const MAX_TRACKINGS_PER_USER = 100;
