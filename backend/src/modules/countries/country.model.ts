import { model, Schema, type Types } from 'mongoose';
import { type CurrencyCode, SUPPORTED_CURRENCY_CODES } from '../../utils/money';
import { POSTAL_CODE_FORMATS, type PostalCodeFormat } from '../../utils/postal-code';
import { isValidTimeZone } from '../../utils/timezone';

/**
 * A country the platform can operate in. Country-level settings drive currency, locale,
 * time zone defaults and postal code validation for everything beneath it.
 */
export interface CountryAttrs {
  name: string;
  /** ISO 3166-1 alpha-2, uppercase, e.g. "CA". */
  code: string;
  /** URL segment, the lowercase ISO code, e.g. "ca". */
  slug: string;
  /** ISO 4217. Every price stored for this country carries this code explicitly. */
  currencyCode: CurrencyCode;
  currencySymbol: string;
  /** BCP 47 locale used for formatting, e.g. "en-CA". */
  defaultLocale: string;
  supportedLocales: string[];
  /** IANA time zone used when a more specific (city/store) zone is unknown. */
  defaultTimezone: string;
  /** Numeric date pattern (date-fns tokens) for compact displays, e.g. "yyyy-MM-dd". */
  dateFormat: string;
  /** Human label for the first-level subdivision, e.g. "Province or territory", "State". */
  regionLabel: string;
  postalCodeFormat: PostalCodeFormat;
  postalCodeLabel: string;
  postalCodeExample?: string;
  /** Disabled countries are invisible to the public API and website. */
  enabled: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export type CountryRecord = CountryAttrs & { _id: Types.ObjectId };

const countrySchema = new Schema<CountryAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    code: { type: String, required: true, trim: true, uppercase: true, match: /^[A-Z]{2}$/ },
    slug: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z]{2}$/ },
    currencyCode: { type: String, required: true, enum: [...SUPPORTED_CURRENCY_CODES] },
    currencySymbol: { type: String, required: true, trim: true, maxlength: 5 },
    defaultLocale: { type: String, required: true, trim: true, match: /^[a-z]{2,3}-[A-Z]{2}$/ },
    supportedLocales: {
      type: [{ type: String, match: /^[a-z]{2,3}-[A-Z]{2}$/ }],
      default: [],
    },
    defaultTimezone: {
      type: String,
      required: true,
      validate: { validator: isValidTimeZone, message: 'Invalid IANA time zone' },
    },
    dateFormat: { type: String, required: true, trim: true, maxlength: 20 },
    regionLabel: { type: String, required: true, trim: true, maxlength: 50 },
    postalCodeFormat: { type: String, required: true, enum: [...POSTAL_CODE_FORMATS] },
    postalCodeLabel: { type: String, required: true, trim: true, maxlength: 30 },
    postalCodeExample: { type: String, trim: true, maxlength: 20 },
    enabled: { type: Boolean, required: true, default: false },
    sortOrder: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, collection: 'countries' },
);

countrySchema.index({ code: 1 }, { unique: true });
countrySchema.index({ slug: 1 }, { unique: true });
countrySchema.index({ enabled: 1, sortOrder: 1, name: 1 });

export const CountryModel = model<CountryAttrs>('Country', countrySchema);
