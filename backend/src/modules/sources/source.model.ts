import { model, Schema, type Types } from 'mongoose';
import {
  COLLECTION_METHODS,
  type CollectionMethod,
  DEFAULT_REQUESTS_PER_MINUTE,
  DEFAULT_STALE_AFTER_HOURS,
  MAX_REQUESTS_PER_MINUTE,
  PERMISSION_STATUSES,
  type PermissionStatus,
} from './source-rules';

/** The permission record: why DealsHub may collect and publish this source's data (spec 7.2). */
export interface SourcePermission {
  status: PermissionStatus;
  automatedCollectionAllowed: boolean;
  redistributionAllowed: boolean;
  /**
   * Expired flyers from this source may stay listed (spec 11.2: "where historical access is
   * permitted"). Only meaningful together with redistribution.
   */
  historicalAccessAllowed: boolean;
  /** The terms of use or agreement reviewed. */
  termsUrl: string | null;
  termsReviewedAt: Date | null;
  /** Required for website collection. */
  robotsTxtReviewedAt: Date | null;
  /** Login, paywall, CAPTCHA or anti-bot measures: website collection is then never allowed. */
  accessRestrictions: boolean;
  /** How permission was given (agreement, email, API terms...). */
  evidence: string | null;
  notes: string | null;
  decidedBy: Types.ObjectId | null;
  decidedAt: Date | null;
}

export interface SourceSchedule {
  /** 5-field cron pattern, evaluated in `timezone`. */
  cron: string;
  timezone: string;
}

export interface SourceAttrs {
  name: string;
  slug: string;
  retailerId: Types.ObjectId;
  countryId: Types.ObjectId;
  countryCode: string;
  collectionMethod: CollectionMethod;
  /** Python collector that runs it (see ADAPTERS); null while none exists. */
  adapterKey: string | null;
  /** Feed or API address used by the collector. */
  endpointUrl: string | null;
  /** Requests per minute to the source (the collectors never exceed it). */
  requestsPerMinute: number;
  /** null = runs only when started by staff. */
  schedule: SourceSchedule | null;
  /** Collected offers not seen again within this many hours become stale. */
  staleAfterHours: number;
  /** Offers that pass every check and match a product exactly go live without a person's review. */
  publishWithoutReview: boolean;
  notes: string | null;
  permission: SourcePermission;
  enabled: boolean;
  lastRunAt: Date | null;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastError: string | null;
  consecutiveFailures: number;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SourceRecord = SourceAttrs & { _id: Types.ObjectId };

export function pendingPermission(): SourcePermission {
  return {
    status: 'pending',
    automatedCollectionAllowed: false,
    redistributionAllowed: false,
    historicalAccessAllowed: false,
    termsUrl: null,
    termsReviewedAt: null,
    robotsTxtReviewedAt: null,
    accessRestrictions: false,
    evidence: null,
    notes: null,
    decidedBy: null,
    decidedAt: null,
  };
}

const permissionSchema = new Schema<SourcePermission>(
  {
    status: { type: String, required: true, enum: PERMISSION_STATUSES, default: 'pending' },
    automatedCollectionAllowed: { type: Boolean, required: true, default: false },
    redistributionAllowed: { type: Boolean, required: true, default: false },
    historicalAccessAllowed: { type: Boolean, required: true, default: false },
    termsUrl: { type: String, default: null, maxlength: 2048 },
    termsReviewedAt: { type: Date, default: null },
    robotsTxtReviewedAt: { type: Date, default: null },
    accessRestrictions: { type: Boolean, required: true, default: false },
    evidence: { type: String, default: null, maxlength: 2000 },
    notes: { type: String, default: null, maxlength: 1000 },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
  },
  { _id: false },
);

const sourceSchema = new Schema<SourceAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, maxlength: 120 },
    retailerId: { type: Schema.Types.ObjectId, ref: 'Retailer', required: true },
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    countryCode: { type: String, required: true, match: /^[A-Z]{2}$/ },
    collectionMethod: { type: String, required: true, enum: COLLECTION_METHODS },
    adapterKey: { type: String, default: null, maxlength: 64 },
    endpointUrl: { type: String, default: null, maxlength: 2048 },
    requestsPerMinute: { type: Number, required: true, min: 1, max: MAX_REQUESTS_PER_MINUTE, default: DEFAULT_REQUESTS_PER_MINUTE },
    schedule: {
      type: new Schema<SourceSchedule>(
        { cron: { type: String, required: true, maxlength: 100 }, timezone: { type: String, required: true, maxlength: 64 } },
        { _id: false },
      ),
      default: null,
    },
    staleAfterHours: { type: Number, required: true, min: 1, max: 24 * 30, default: DEFAULT_STALE_AFTER_HOURS },
    publishWithoutReview: { type: Boolean, required: true, default: false },
    notes: { type: String, default: null, maxlength: 1000 },
    permission: { type: permissionSchema, required: true, default: pendingPermission },
    enabled: { type: Boolean, required: true, default: false },
    lastRunAt: { type: Date, default: null },
    lastSuccessAt: { type: Date, default: null },
    lastFailureAt: { type: Date, default: null },
    lastError: { type: String, default: null, maxlength: 1000 },
    consecutiveFailures: { type: Number, required: true, default: 0, min: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'sources' },
);

sourceSchema.index({ slug: 1 }, { unique: true });
sourceSchema.index({ retailerId: 1 });
sourceSchema.index({ countryId: 1, enabled: 1 });
sourceSchema.index({ 'permission.status': 1 });

export const SourceModel = model<SourceAttrs>('Source', sourceSchema);
