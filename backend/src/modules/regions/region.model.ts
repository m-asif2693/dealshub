import { model, Schema, type Types } from 'mongoose';
import { SLUG_PATTERN } from '../../utils/slug';
import { isValidTimeZone } from '../../utils/timezone';

export const REGION_TYPES = ['province', 'territory', 'state', 'federal_district', 'other'] as const;
export type RegionType = (typeof REGION_TYPES)[number];

/** First-level subdivision of a country: a Canadian province/territory or a US state. */
export interface RegionAttrs {
  countryId: Types.ObjectId;
  name: string;
  /** Subdivision code without the country prefix, e.g. "ON". */
  code: string;
  /** Full ISO 3166-2 code, e.g. "CA-ON". Globally unique. */
  isoCode: string;
  /** URL segment, unique within the country, e.g. "ontario". */
  slug: string;
  type: RegionType;
  /** Default IANA time zone for the region; cities carry their own authoritative zone. */
  timezone?: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export type RegionRecord = RegionAttrs & { _id: Types.ObjectId };

const regionSchema = new Schema<RegionAttrs>(
  {
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    code: { type: String, required: true, trim: true, uppercase: true, match: /^[A-Z0-9]{1,3}$/ },
    isoCode: { type: String, required: true, trim: true, uppercase: true, match: /^[A-Z]{2}-[A-Z0-9]{1,3}$/ },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    type: { type: String, required: true, enum: [...REGION_TYPES] },
    timezone: {
      type: String,
      validate: { validator: isValidTimeZone, message: 'Invalid IANA time zone' },
    },
    enabled: { type: Boolean, required: true, default: false },
    sortOrder: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, collection: 'regions' },
);

regionSchema.index({ countryId: 1, code: 1 }, { unique: true });
regionSchema.index({ countryId: 1, slug: 1 }, { unique: true });
regionSchema.index({ isoCode: 1 }, { unique: true });
regionSchema.index({ countryId: 1, enabled: 1, sortOrder: 1, name: 1 });

export const RegionModel = model<RegionAttrs>('Region', regionSchema);
