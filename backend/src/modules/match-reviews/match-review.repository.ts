import { trusted, type Types } from 'mongoose';
import {
  type MatchReviewAttrs,
  MatchReviewModel,
  type MatchReviewRecord,
  type MatchReviewStatus,
  pairKeyOf,
} from './match-review.model';

export type NewMatchReview = Pick<
  MatchReviewAttrs,
  'productId' | 'candidateId' | 'verdict' | 'score' | 'reasons' | 'differences' | 'source'
>;

export type ReviewStatusFilter = MatchReviewStatus | 'resolved' | 'all';

function statusQuery(status: ReviewStatusFilter): Record<string, unknown> {
  if (status === 'all') return {};
  if (status === 'resolved') return { status: trusted({ $in: ['merged', 'distinct', 'obsolete'] }) };
  return { status };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
}

export class MatchReviewRepository {
  findById(id: Types.ObjectId | string): Promise<MatchReviewRecord | null> {
    return MatchReviewModel.findById(id).lean<MatchReviewRecord>().exec();
  }

  findByPair(a: Types.ObjectId, b: Types.ObjectId): Promise<MatchReviewRecord | null> {
    return MatchReviewModel.findOne({ pairKey: pairKeyOf(a, b) }).lean<MatchReviewRecord>().exec();
  }

  /**
   * Raises a review for a pair unless one exists. A pair whose review became obsolete (a product
   * was archived, then restored) is opened again; pairs decided by a person stay decided.
   */
  async raise(review: NewMatchReview): Promise<'created' | 'reopened' | 'exists'> {
    const pairKey = pairKeyOf(review.productId, review.candidateId);
    const existing = await MatchReviewModel.findOne({ pairKey }).lean<MatchReviewRecord>().exec();
    if (existing) {
      if (existing.status !== 'obsolete') return 'exists';
      const reopened = await MatchReviewModel.updateOne(
        { _id: existing._id, status: 'obsolete' },
        { $set: { ...review, status: 'pending', keptProductId: null, resolvedBy: null, resolvedAt: null, resolutionNote: null } },
      ).exec();
      return reopened.modifiedCount > 0 ? 'reopened' : 'exists';
    }
    try {
      await MatchReviewModel.create({ ...review, kind: 'duplicate', pairKey, status: 'pending' });
      return 'created';
    } catch (error) {
      if (isDuplicateKeyError(error)) return 'exists'; // raised concurrently by another check
      throw error;
    }
  }

  /** Records a decision taken without a pending review (e.g. "this is a different product" when creating it). */
  async recordDecision(review: NewMatchReview & { status: 'distinct'; resolvedBy: Types.ObjectId | null; resolvedAt: Date; resolutionNote: string }): Promise<void> {
    const pairKey = pairKeyOf(review.productId, review.candidateId);
    await MatchReviewModel.updateOne(
      { pairKey },
      { $set: { ...review, kind: 'duplicate', pairKey, keptProductId: null } },
      { upsert: true },
    ).exec();
  }

  list(status: ReviewStatusFilter, skip: number, limit: number): Promise<MatchReviewRecord[]> {
    const order: Record<string, 1 | -1> = status === 'pending' ? { score: -1, createdAt: 1, _id: 1 } : { updatedAt: -1, _id: -1 };
    return MatchReviewModel.find(statusQuery(status)).sort(order).skip(skip).limit(limit).lean<MatchReviewRecord[]>().exec();
  }

  count(status: ReviewStatusFilter): Promise<number> {
    return MatchReviewModel.countDocuments(statusQuery(status)).exec();
  }

  /** Reviews (any status) that involve a product, newest first. */
  findForProduct(productId: Types.ObjectId, limit: number): Promise<MatchReviewRecord[]> {
    return MatchReviewModel.find({ $or: [{ productId }, { candidateId: productId }] })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean<MatchReviewRecord[]>()
      .exec();
  }

  /** Pending review counts per product id. */
  async countPendingByProduct(productIds: readonly Types.ObjectId[]): Promise<Map<string, number>> {
    if (productIds.length === 0) return new Map();
    const rows = await MatchReviewModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { status: 'pending', $or: [{ productId: { $in: productIds } }, { candidateId: { $in: productIds } }] } },
      { $project: { ids: ['$productId', '$candidateId'] } },
      { $unwind: '$ids' },
      { $match: { ids: { $in: productIds } } },
      { $group: { _id: '$ids', count: { $sum: 1 } } },
    ]).exec();
    return new Map(rows.map((row) => [row._id.toString(), row.count]));
  }

  /** Closes the pending reviews of a product that left the active catalogue. */
  async markObsoleteForProduct(productId: Types.ObjectId, now: Date): Promise<number> {
    const result = await MatchReviewModel.updateMany(
      { status: 'pending', $or: [{ productId }, { candidateId: productId }] },
      { $set: { status: 'obsolete', resolvedAt: now, resolutionNote: 'A product of this pair left the catalogue' } },
    ).exec();
    return result.modifiedCount;
  }

  /** Undoes a claimed decision whose follow-up failed (e.g. the merge was refused). */
  async reopen(id: Types.ObjectId): Promise<void> {
    await MatchReviewModel.updateOne(
      { _id: id },
      { $set: { status: 'pending', keptProductId: null, resolvedBy: null, resolvedAt: null, resolutionNote: null } },
    ).exec();
  }

  /** Applies a decision if the review is still pending (first decision wins). */
  resolve(
    id: Types.ObjectId,
    decision: { status: 'merged' | 'distinct'; keptProductId: Types.ObjectId | null; resolvedBy: Types.ObjectId | null; resolvedAt: Date; resolutionNote: string | null },
  ): Promise<MatchReviewRecord | null> {
    return MatchReviewModel.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: decision }, { returnDocument: 'after' })
      .lean<MatchReviewRecord>()
      .exec();
  }
}

export const matchReviewRepository = new MatchReviewRepository();
