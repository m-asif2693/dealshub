import { model, Schema, type Types } from 'mongoose';
import { type GeoPoint, pointSchema } from '../../database/schemas/geo-point';
import { SLUG_PATTERN } from '../../utils/slug';
import { isValidTimeZone } from '../../utils/timezone';

export type { GeoPoint } from '../../database/schemas/geo-point';

export interface CityAttrs {
  countryId: Types.ObjectId;
  regionId: Types.ObjectId;
  name: string;
  /** URL segment, unique within the region, e.g. "toronto". */
  slug: string;
  /** Stable, globally unique identifier, e.g. "CA-ON-TORONTO". */
  code: string;
  /** Authoritative IANA time zone for deals, flyers and reminders in this city. */
  timezone: string;
  /** Approximate city centre, used later for distance-based features. */
  location?: GeoPoint;
  /**
   * Optional postal code prefixes that belong to this city (e.g. Toronto FSAs start with "M").
   * When set, user-entered postal codes outside these prefixes are rejected for this city.
   */
  postalCodePrefixes: string[];
  enabled: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export type CityRecord = CityAttrs & { _id: Types.ObjectId };

const citySchema = new Schema<CityAttrs>(
  {
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    regionId: { type: Schema.Types.ObjectId, ref: 'Region', required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      match: /^[A-Z]{2}-[A-Z0-9]{1,3}-[A-Z0-9]+(?:-[A-Z0-9]+)*$/,
    },
    timezone: {
      type: String,
      required: true,
      validate: { validator: isValidTimeZone, message: 'Invalid IANA time zone' },
    },
    location: { type: pointSchema, required: false },
    postalCodePrefixes: {
      type: [{ type: String, trim: true, uppercase: true, match: /^[A-Z0-9]{1,5}$/ }],
      default: [],
    },
    enabled: { type: Boolean, required: true, default: false },
    sortOrder: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, collection: 'cities' },
);

citySchema.index({ regionId: 1, slug: 1 }, { unique: true });
citySchema.index({ code: 1 }, { unique: true });
citySchema.index({ countryId: 1, regionId: 1, enabled: 1, sortOrder: 1, name: 1 });
citySchema.index({ location: '2dsphere' });

export const CityModel = model<CityAttrs>('City', citySchema);
