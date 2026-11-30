import { trusted, type Types } from 'mongoose';
import {
  type HeldOffer,
  type LinkMethod,
  type ListingCandidate,
  type ListingDecision,
  type ListingReviewAttrs,
  ListingReviewModel,
  type ListingReviewRecord,
  type ListingReviewStatus,
  type ListingSnapshot,
  MAX_HELD_OFFERS,
  SourceProductLinkModel,
  type SourceProductLinkRecord,
} from './listing-review.models';

// sanitizeFilter: operator objects are marked with trusted() individually (see product.repository).

export class ListingReviewRepository {
  findById(id: Types.ObjectId | string): Promise<ListingReviewRecord | null> {
    return ListingReviewModel.findById(id).lean<ListingReviewRecord>().exec();
  }

  findPending(sourceId: Types.ObjectId, listingKey: string): Promise<ListingReviewRecord | null> {
    return ListingReviewModel.findOne({ sourceId, listingKey, status: 'pending' }).lean<ListingReviewRecord>().exec();
  }

  /**
   * Holds an offer for a listing waiting for a person: one pending review per listing; the latest
   * offer for each offer id is kept (at most MAX_HELD_OFFERS).
   */
  async hold(input: {
    sourceId: Types.ObjectId;
    retailerId: Types.ObjectId;
    listingKey: string;
    externalProductId: string | null;
    listing: ListingSnapshot;
    decision: ListingDecision;
    candidates: ListingCandidate[];
    offer: HeldOffer;
  }): Promise<ListingReviewRecord> {
    const { offer, ...facts } = input;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const existing = await this.findPending(input.sourceId, input.listingKey);
      if (existing) {
        const offers = [...existing.heldOffers.filter((held) => held.externalId !== offer.externalId), offer].slice(-MAX_HELD_OFFERS);
        const updated = await ListingReviewModel.findOneAndUpdate(
          { _id: existing._id, status: 'pending' },
          { $set: { listing: facts.listing, decision: facts.decision, candidates: facts.candidates, heldOffers: offers } },
          { returnDocument: 'after' },
        )
          .lean<ListingReviewRecord>()
          .exec();
        if (updated) return updated;
        continue;
      }
      try {
        const created = await ListingReviewModel.create({ ...facts, heldOffers: [offer], status: 'pending' });
        return created.toObject<ListingReviewRecord>();
      } catch (error) {
        // Another batch raised the same review a moment ago: add the offer to it instead.
        if ((error as { code?: unknown }).code !== 11000) throw error;
      }
    }
    throw new Error('Could not hold the listing for review');
  }

  /** Ends a pending review (first decision wins). */
  resolve(
    id: Types.ObjectId,
    set: { status: Exclude<ListingReviewStatus, 'pending'>; resolvedProductId: Types.ObjectId | null; resolvedBy: Types.ObjectId | null; resolvedAt: Date; resolutionNote: string | null },
  ): Promise<ListingReviewRecord | null> {
    return ListingReviewModel.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: { ...set, heldOffers: [] } }, { returnDocument: 'after' })
      .lean<ListingReviewRecord>()
      .exec();
  }

  list(status: ListingReviewStatus | 'resolved' | 'all', skip: number, limit: number, sourceId?: Types.ObjectId): Promise<ListingReviewRecord[]> {
    return ListingReviewModel.find(this.query(status, sourceId)).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean<ListingReviewRecord[]>().exec();
  }

  count(status: ListingReviewStatus | 'resolved' | 'all', sourceId?: Types.ObjectId): Promise<number> {
    return ListingReviewModel.countDocuments(this.query(status, sourceId)).exec();
  }

  async markSourceObsolete(sourceId: Types.ObjectId, now: Date): Promise<void> {
    await ListingReviewModel.updateMany(
      { sourceId, status: 'pending' },
      { $set: { status: 'obsolete', resolvedAt: now, resolutionNote: 'The source was deleted', heldOffers: [] } },
    ).exec();
  }

  private query(status: ListingReviewStatus | 'resolved' | 'all', sourceId?: Types.ObjectId): Record<string, unknown> {
    const query: Record<string, unknown> = {};
    if (status === 'resolved') query.status = trusted({ $in: ['linked', 'created', 'ignored', 'obsolete'] });
    else if (status !== 'all') query.status = status;
    if (sourceId) query.sourceId = sourceId;
    return query;
  }

  // ------------------------------------------------------------ links

  findLink(sourceId: Types.ObjectId, listingKey: string): Promise<SourceProductLinkRecord | null> {
    return SourceProductLinkModel.findOne({ sourceId, listingKey }).lean<SourceProductLinkRecord>().exec();
  }

  async saveLink(input: { sourceId: Types.ObjectId; listingKey: string; productId: Types.ObjectId | null; ignored: boolean; method: LinkMethod; createdBy: Types.ObjectId | null }): Promise<void> {
    await SourceProductLinkModel.updateOne(
      { sourceId: input.sourceId, listingKey: input.listingKey },
      { $set: { productId: input.productId, ignored: input.ignored, method: input.method, createdBy: input.createdBy } },
      { upsert: true },
    ).exec();
  }

  /** A merged product's links move to the product kept. */
  async repointLinks(fromProductId: Types.ObjectId, toProductId: Types.ObjectId): Promise<void> {
    await SourceProductLinkModel.updateMany({ productId: fromProductId }, { $set: { productId: toProductId } }).exec();
  }

  async deleteLinksForSource(sourceId: Types.ObjectId): Promise<void> {
    await SourceProductLinkModel.deleteMany({ sourceId }).exec();
  }
}

export const listingReviewRepository = new ListingReviewRepository();

export type { ListingReviewAttrs };
