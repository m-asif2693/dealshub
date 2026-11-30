import { model, Schema, type Types } from 'mongoose';
import { type CurrencyCode, SUPPORTED_CURRENCY_CODES } from '../../utils/money';
import { SLUG_PATTERN } from '../../utils/slug';

/**
 * Where a retailer stands in the data-permission process. Only the system may set `approved`
 * (an approved source permission exists, Phase 5) and `integrated` (an adapter is implemented
 * and tested); admins move retailers between the manual states.
 */
export const INTEGRATION_STATUSES = [
  'not_started',
  'evaluating',
  'permission_pending',
  'approved',
  'integrated',
  'blocked',
] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export const ADMIN_SETTABLE_INTEGRATION_STATUSES = [
  'not_started',
  'evaluating',
  'permission_pending',
  'blocked',
] as const satisfies readonly IntegrationStatus[];

/** Why DealsHub may display a retailer's logo (logos are trademarks). */
export const LOGO_PERMISSION_BASES = [
  'retailer_provided',
  'brand_guidelines',
  'partner_agreement',
  'licensed',
  'other',
] as const;
export type LogoPermissionBasis = (typeof LOGO_PERMISSION_BASES)[number];

export interface RetailerLogo {
  key: string;
  contentType: string;
  width: number;
  height: number;
  bytes: number;
  permissionBasis: LogoPermissionBasis;
  permissionNotes: string | null;
  uploadedBy: Types.ObjectId | null;
  uploadedAt: Date;
}

export interface RetailerAttrs {
  name: string;
  /** URL segment, unique within a country, e.g. "no-frills". */
  slug: string;
  description: string | null;
  websiteUrl: string | null;
  officialFlyerUrl: string | null;
  countryId: Types.ObjectId;
  /** Denormalised from the country ("CA"); never accepted from input. */
  countryCode: string;
  /** Always the country's currency; never accepted from input. */
  currencyCode: CurrencyCode;
  /** Only present when an admin has recorded permission to display it. */
  logo: RetailerLogo | null;
  integrationStatus: IntegrationStatus;
  integrationNotes: string | null;
  /** Disabled retailers (and their stores) are hidden from the public site. */
  enabled: boolean;
  /** Archived retailers are retired: hidden everywhere except the admin "Archived" filter. */
  archivedAt: Date | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RetailerRecord = RetailerAttrs & { _id: Types.ObjectId };

const logoSchema = new Schema<RetailerLogo>(
  {
    key: { type: String, required: true },
    contentType: { type: String, required: true },
    width: { type: Number, required: true, min: 1 },
    height: { type: Number, required: true, min: 1 },
    bytes: { type: Number, required: true, min: 1 },
    permissionBasis: { type: String, required: true, enum: LOGO_PERMISSION_BASES },
    permissionNotes: { type: String, default: null, maxlength: 1000 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false },
);

const retailerSchema = new Schema<RetailerAttrs>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    description: { type: String, default: null, trim: true, maxlength: 1000 },
    websiteUrl: { type: String, default: null, maxlength: 2048 },
    officialFlyerUrl: { type: String, default: null, maxlength: 2048 },
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    countryCode: { type: String, required: true, uppercase: true, match: /^[A-Z]{2}$/ },
    currencyCode: { type: String, required: true, enum: [...SUPPORTED_CURRENCY_CODES] },
    logo: { type: logoSchema, default: null },
    integrationStatus: { type: String, required: true, enum: INTEGRATION_STATUSES, default: 'not_started' },
    integrationNotes: { type: String, default: null, trim: true, maxlength: 2000 },
    enabled: { type: Boolean, required: true, default: false },
    archivedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'retailers' },
);

retailerSchema.index({ countryId: 1, slug: 1 }, { unique: true });
retailerSchema.index({ countryId: 1, enabled: 1, archivedAt: 1, name: 1 });
retailerSchema.index({ name: 1 });

export const RetailerModel = model<RetailerAttrs>('Retailer', retailerSchema);
