import { model, Schema, type Types } from 'mongoose';

/**
 * Uncertain product matches waiting for a person (spec 5.3 "If a match is uncertain, send it for
 * admin review"). Phase 3 raises reviews for possible duplicate catalogue products; Phase 5 adds
 * reviews for incoming retailer listings.
 */
export const MATCH_REVIEW_KINDS = ['duplicate'] as const;
export type MatchReviewKind = (typeof MATCH_REVIEW_KINDS)[number];

/**
 * pending  - waiting for a decision
 * merged   - confirmed duplicates; one product was merged into the other
 * distinct - confirmed different products; the pair is never raised again
 * obsolete - one of the products was archived, deleted or merged elsewhere before a decision
 */
export const MATCH_REVIEW_STATUSES = ['pending', 'merged', 'distinct', 'obsolete'] as const;
export type MatchReviewStatus = (typeof MATCH_REVIEW_STATUSES)[number];

export const MATCH_REVIEW_SOURCES = ['product_created', 'product_updated', 'duplicate_scan'] as const;
export type MatchReviewSource = (typeof MATCH_REVIEW_SOURCES)[number];

export interface MatchReviewAttrs {
  kind: MatchReviewKind;
  /** The product whose check raised the review (usually the newer one). */
  productId: Types.ObjectId;
  /** The existing product it may duplicate. */
  candidateId: Types.ObjectId;
  /** "<lower id>:<higher id>" - one review per pair of products, ever. */
  pairKey: string;
  /** Matcher verdict and score when the review was raised. */
  verdict: 'exact' | 'probable';
  score: number;
  reasons: string[];
  differences: string[];
  source: MatchReviewSource;
  status: MatchReviewStatus;
  /** The product kept when the pair was merged. */
  keptProductId: Types.ObjectId | null;
  resolvedBy: Types.ObjectId | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type MatchReviewRecord = MatchReviewAttrs & { _id: Types.ObjectId };

export function pairKeyOf(a: Types.ObjectId | string, b: Types.ObjectId | string): string {
  const [first, second] = [a.toString(), b.toString()].sort();
  return `${first}:${second}`;
}

const matchReviewSchema = new Schema<MatchReviewAttrs>(
  {
    kind: { type: String, required: true, enum: MATCH_REVIEW_KINDS, default: 'duplicate' },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    candidateId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    pairKey: { type: String, required: true, match: /^[a-f\d]{24}:[a-f\d]{24}$/ },
    verdict: { type: String, required: true, enum: ['exact', 'probable'] },
    score: { type: Number, required: true, min: 0, max: 1 },
    reasons: { type: [String], default: [] },
    differences: { type: [String], default: [] },
    source: { type: String, required: true, enum: MATCH_REVIEW_SOURCES },
    status: { type: String, required: true, enum: MATCH_REVIEW_STATUSES, default: 'pending' },
    keptProductId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, default: null, maxlength: 500 },
  },
  { timestamps: true, collection: 'productMatchReviews' },
);

matchReviewSchema.index({ pairKey: 1 }, { unique: true });
matchReviewSchema.index({ status: 1, createdAt: -1 });
matchReviewSchema.index({ productId: 1, status: 1 });
matchReviewSchema.index({ candidateId: 1, status: 1 });

export const MatchReviewModel = model<MatchReviewAttrs>('MatchReview', matchReviewSchema);
