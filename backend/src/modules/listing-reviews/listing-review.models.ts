import { model, Schema, type Types } from 'mongoose';

/**
 * Collected listings that could not be matched to a catalogue product with certainty (spec 5.3:
 * "If a match is uncertain, send it for admin review"), and the links reviewers made so the same
 * listing is matched at once next time.
 */

/**
 * pending  - waiting for a person; offers received meanwhile are held here
 * linked   - matched to an existing product (held offers released)
 * created  - a new catalogue product was created from the listing (held offers released)
 * ignored  - not a product DealsHub lists; later offers for it are refused
 * obsolete - the source was deleted before a decision
 */
export const LISTING_REVIEW_STATUSES = ['pending', 'linked', 'created', 'ignored', 'obsolete'] as const;
export type ListingReviewStatus = (typeof LISTING_REVIEW_STATUSES)[number];

/** needs_review: similar products exist; no_match: nothing like it in the catalogue. */
export const LISTING_DECISIONS = ['needs_review', 'no_match'] as const;
export type ListingDecision = (typeof LISTING_DECISIONS)[number];

export const MAX_HELD_OFFERS = 20;

export interface ListingSnapshot {
  name: string;
  brand: string | null;
  size: string | null;
  barcode: string | null;
  url: string | null;
}

export interface ListingCandidate {
  productId: Types.ObjectId;
  verdict: 'exact' | 'probable' | 'alternative';
  score: number;
  reasons: string[];
  differences: string[];
}

export interface HeldOffer {
  externalId: string;
  syncRunId: Types.ObjectId;
  /** The validated record, released as a deal once the listing is matched. */
  record: Record<string, unknown>;
  receivedAt: Date;
}

export interface ListingReviewAttrs {
  sourceId: Types.ObjectId;
  retailerId: Types.ObjectId;
  /** Identifies the listing at the source (its product id, else barcode, else name and size). */
  listingKey: string;
  externalProductId: string | null;
  listing: ListingSnapshot;
  decision: ListingDecision;
  candidates: ListingCandidate[];
  heldOffers: HeldOffer[];
  status: ListingReviewStatus;
  resolvedProductId: Types.ObjectId | null;
  resolvedBy: Types.ObjectId | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ListingReviewRecord = ListingReviewAttrs & { _id: Types.ObjectId };

const listingReviewSchema = new Schema<ListingReviewAttrs>(
  {
    sourceId: { type: Schema.Types.ObjectId, ref: 'Source', required: true },
    retailerId: { type: Schema.Types.ObjectId, ref: 'Retailer', required: true },
    listingKey: { type: String, required: true, maxlength: 300 },
    externalProductId: { type: String, default: null, maxlength: 200 },
    listing: {
      type: new Schema<ListingSnapshot>(
        {
          name: { type: String, required: true, maxlength: 300 },
          brand: { type: String, default: null, maxlength: 120 },
          size: { type: String, default: null, maxlength: 60 },
          barcode: { type: String, default: null, maxlength: 20 },
          url: { type: String, default: null, maxlength: 2048 },
        },
        { _id: false },
      ),
      required: true,
    },
    decision: { type: String, required: true, enum: LISTING_DECISIONS },
    candidates: {
      type: [
        new Schema<ListingCandidate>(
          {
            productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
            verdict: { type: String, required: true, enum: ['exact', 'probable', 'alternative'] },
            score: { type: Number, required: true, min: 0, max: 1 },
            reasons: { type: [String], default: [] },
            differences: { type: [String], default: [] },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    heldOffers: {
      type: [
        new Schema<HeldOffer>(
          {
            externalId: { type: String, required: true, maxlength: 200 },
            syncRunId: { type: Schema.Types.ObjectId, ref: 'SyncRun', required: true },
            record: { type: Schema.Types.Mixed, required: true },
            receivedAt: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    status: { type: String, required: true, enum: LISTING_REVIEW_STATUSES, default: 'pending' },
    resolvedProductId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, default: null, maxlength: 500 },
  },
  { timestamps: true, collection: 'listingReviews' },
);

listingReviewSchema.index({ sourceId: 1, listingKey: 1 }, { unique: true, partialFilterExpression: { status: 'pending' }, name: 'pending_listing_unique' });
listingReviewSchema.index({ status: 1, updatedAt: -1 });
listingReviewSchema.index({ sourceId: 1, status: 1 });

export const ListingReviewModel = model<ListingReviewAttrs>('ListingReview', listingReviewSchema);

// ---------------------------------------------------------------- links

export const LINK_METHODS = ['barcode', 'exact_match', 'reviewer'] as const;
export type LinkMethod = (typeof LINK_METHODS)[number];

/** A source's listing → catalogue product (or "ignored"), so it is matched at once next time. */
export interface SourceProductLinkAttrs {
  sourceId: Types.ObjectId;
  listingKey: string;
  productId: Types.ObjectId | null;
  ignored: boolean;
  method: LinkMethod;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SourceProductLinkRecord = SourceProductLinkAttrs & { _id: Types.ObjectId };

const linkSchema = new Schema<SourceProductLinkAttrs>(
  {
    sourceId: { type: Schema.Types.ObjectId, ref: 'Source', required: true },
    listingKey: { type: String, required: true, maxlength: 300 },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    ignored: { type: Boolean, required: true, default: false },
    method: { type: String, required: true, enum: LINK_METHODS },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'sourceProductLinks' },
);

linkSchema.index({ sourceId: 1, listingKey: 1 }, { unique: true });
linkSchema.index({ productId: 1 });

export const SourceProductLinkModel = model<SourceProductLinkAttrs>('SourceProductLink', linkSchema);
