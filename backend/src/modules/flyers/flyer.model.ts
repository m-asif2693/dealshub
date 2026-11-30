import { model, Schema, type Types } from 'mongoose';
import { type CurrencyCode, SUPPORTED_CURRENCY_CODES } from '../../utils/money';
import { DEAL_SCOPES, type DealScope } from '../deals/deal-rules';
import { FLYER_STATUSES, type FlyerStatus, MAX_FLYER_PAGES } from './flyer-rules';

/** One page image, re-encoded by the API. Stored only while the flyer's source permits redistribution. */
export interface FlyerPage {
  _id: Types.ObjectId;
  key: string;
  width: number;
  height: number;
  bytes: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
  uploadedBy: Types.ObjectId | null;
  uploadedAt: Date;
}

export interface FlyerStatusChange {
  status: FlyerStatus;
  at: Date;
  by: Types.ObjectId | null;
  note: string | null;
}

/** A retailer's weekly flyer (spec 11.1). */
export interface FlyerAttrs {
  retailerId: Types.ObjectId;
  /** Same meaning as a deal's scope: one store, a city, a province/state or the whole country. */
  scope: DealScope;
  storeId: Types.ObjectId | null;
  countryId: Types.ObjectId;
  countryCode: string;
  regionId: Types.ObjectId | null;
  cityIds: Types.ObjectId[];
  timezone: string;
  /** Unique, for the public URL. */
  slug: string;
  title: string;
  /** The original flyer at the retailer (always linked). */
  flyerUrl: string;
  /** An authorised document (e.g. the retailer's PDF), linked only where the source permits it. */
  documentUrl: string | null;
  /** Calendar dates as printed (local to `timezone`). */
  startDate: string;
  expiryDate: string;
  startsAt: Date;
  /** Exclusive end: 00:00 the day after `expiryDate`. */
  expiresAt: Date;
  currencyCode: CurrencyCode;
  /** The data source and its permission record; null for flyers recorded by staff without one. */
  sourceId: Types.ObjectId | null;
  /** The flyer's id at the source (collected flyers). */
  externalId: string | null;
  syncRunId: Types.ObjectId | null;
  pages: FlyerPage[];
  status: FlyerStatus;
  statusHistory: FlyerStatusChange[];
  publishedAt: Date | null;
  lastVerifiedAt: Date | null;
  verifiedBy: Types.ObjectId | null;
  /** Internal notes for staff. */
  notes: string | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type FlyerRecord = FlyerAttrs & { _id: Types.ObjectId };

const pageSchema = new Schema<FlyerPage>({
  key: { type: String, required: true },
  width: { type: Number, required: true, min: 1 },
  height: { type: Number, required: true, min: 1 },
  bytes: { type: Number, required: true, min: 1 },
  thumbnailWidth: { type: Number, required: true, min: 1 },
  thumbnailHeight: { type: Number, required: true, min: 1 },
  uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  uploadedAt: { type: Date, required: true },
});

const statusChangeSchema = new Schema<FlyerStatusChange>(
  {
    status: { type: String, required: true, enum: FLYER_STATUSES },
    at: { type: Date, required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, default: null, maxlength: 500 },
  },
  { _id: false },
);

const flyerSchema = new Schema<FlyerAttrs>(
  {
    retailerId: { type: Schema.Types.ObjectId, ref: 'Retailer', required: true },
    scope: { type: String, required: true, enum: DEAL_SCOPES },
    storeId: { type: Schema.Types.ObjectId, ref: 'Store', default: null },
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    countryCode: { type: String, required: true, match: /^[A-Z]{2}$/ },
    regionId: { type: Schema.Types.ObjectId, ref: 'Region', default: null },
    cityIds: { type: [{ type: Schema.Types.ObjectId, ref: 'City' }], default: [] },
    timezone: { type: String, required: true, maxlength: 64 },
    slug: { type: String, required: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    flyerUrl: { type: String, required: true, maxlength: 2048 },
    documentUrl: { type: String, default: null, maxlength: 2048 },
    startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    expiryDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    currencyCode: { type: String, required: true, enum: [...SUPPORTED_CURRENCY_CODES] },
    sourceId: { type: Schema.Types.ObjectId, ref: 'Source', default: null },
    externalId: { type: String, default: null, maxlength: 200 },
    syncRunId: { type: Schema.Types.ObjectId, ref: 'SyncRun', default: null },
    pages: {
      type: [pageSchema],
      default: [],
      validate: { validator: (pages: unknown[]) => pages.length <= MAX_FLYER_PAGES, message: `A flyer has at most ${MAX_FLYER_PAGES} pages` },
    },
    status: { type: String, required: true, enum: FLYER_STATUSES, default: 'draft' },
    statusHistory: { type: [statusChangeSchema], default: [] },
    publishedAt: { type: Date, default: null },
    lastVerifiedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, default: null, maxlength: 1000 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'flyers' },
);

flyerSchema.index({ slug: 1 }, { unique: true });
// Public listings: a city's published flyers by validity.
flyerSchema.index({ cityIds: 1, status: 1, expiresAt: 1 });
flyerSchema.index({ retailerId: 1, startsAt: -1 });
flyerSchema.index({ storeId: 1, status: 1 });
// Admin list and collected flyers (one flyer per id at a source).
flyerSchema.index({ status: 1, startsAt: -1 });
flyerSchema.index({ sourceId: 1, externalId: 1 }, { unique: true, partialFilterExpression: { externalId: { $type: 'string' } }, name: 'source_external_unique' });

export const FlyerModel = model<FlyerAttrs>('Flyer', flyerSchema);
