import { model, Schema, type Types } from 'mongoose';
import { type GeoPoint, pointSchema } from '../../database/schemas/geo-point';
import { SLUG_PATTERN } from '../../utils/slug';
import { isValidTimeZone } from '../../utils/timezone';
import { CLOSES_PATTERN, DAYS_OF_WEEK, type OpeningPeriod, OPENS_PATTERN } from './opening-hours';

export interface StoreAddress {
  /** Street address, e.g. "123 Queen St W". */
  line1: string;
  /** Unit, suite or mall, optional. */
  line2: string | null;
  /** Normalised per the country's format: "M5V 2T6" (CA postal code) or "10001" (US ZIP code). */
  postalCode: string;
}

export interface StoreHours {
  periods: OpeningPeriod[];
  /** Hours are shown publicly only once someone has verified them (spec: "if verified"). */
  verifiedAt: Date | null;
  verifiedBy: Types.ObjectId | null;
}

/**
 * A physical branch of a retailer. Its country and region are always derived from its city, and
 * its country must be the retailer's country.
 */
export interface StoreAttrs {
  retailerId: Types.ObjectId;
  countryId: Types.ObjectId;
  regionId: Types.ObjectId;
  cityId: Types.ObjectId;
  name: string;
  /** URL segment, unique within the city. */
  slug: string;
  address: StoreAddress;
  location: GeoPoint | null;
  /** IANA time zone; defaults to the city's. */
  timezone: string;
  hours: StoreHours | null;
  /** E.164, e.g. "+14165550123". */
  phone: string | null;
  /** The branch's page on the retailer's website. */
  websiteUrl: string | null;
  /** The retailer's own store number, for future integrations. Unique per retailer. */
  externalStoreId: string | null;
  enabled: boolean;
  archivedAt: Date | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type StoreRecord = StoreAttrs & { _id: Types.ObjectId };

const addressSchema = new Schema<StoreAddress>(
  {
    line1: { type: String, required: true, trim: true, maxlength: 200 },
    line2: { type: String, default: null, trim: true, maxlength: 200 },
    postalCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 12 },
  },
  { _id: false },
);

const periodSchema = new Schema<OpeningPeriod>(
  {
    day: { type: String, required: true, enum: DAYS_OF_WEEK },
    opens: { type: String, required: true, match: OPENS_PATTERN },
    closes: { type: String, required: true, match: CLOSES_PATTERN },
  },
  { _id: false },
);

const hoursSchema = new Schema<StoreHours>(
  {
    periods: { type: [periodSchema], default: [] },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { _id: false },
);

const storeSchema = new Schema<StoreAttrs>(
  {
    retailerId: { type: Schema.Types.ObjectId, ref: 'Retailer', required: true },
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    regionId: { type: Schema.Types.ObjectId, ref: 'Region', required: true },
    cityId: { type: Schema.Types.ObjectId, ref: 'City', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    address: { type: addressSchema, required: true },
    location: { type: pointSchema, default: null },
    timezone: {
      type: String,
      required: true,
      validate: { validator: isValidTimeZone, message: 'Invalid IANA time zone' },
    },
    hours: { type: hoursSchema, default: null },
    phone: { type: String, default: null, match: /^\+[1-9]\d{6,14}$/ },
    websiteUrl: { type: String, default: null, maxlength: 2048 },
    externalStoreId: { type: String, default: null, trim: true, maxlength: 64 },
    enabled: { type: Boolean, required: true, default: false },
    archivedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'stores' },
);

storeSchema.index({ cityId: 1, slug: 1 }, { unique: true });
storeSchema.index({ cityId: 1, enabled: 1, archivedAt: 1, retailerId: 1, name: 1 });
storeSchema.index({ retailerId: 1, cityId: 1 });
storeSchema.index({ location: '2dsphere' });
storeSchema.index(
  { retailerId: 1, externalStoreId: 1 },
  { unique: true, partialFilterExpression: { externalStoreId: { $type: 'string' } } },
);

export const StoreModel = model<StoreAttrs>('Store', storeSchema);
