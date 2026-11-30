import { type PipelineStage, trusted, Types } from 'mongoose';
import { type DealStatus, GRAMS_PER_POUND, type PromotionType } from './deal-rules';
import {
  type DealAttrs,
  DealModel,
  type DealProductFacets,
  type DealRecord,
  type DealStatusChange,
  type PriceObservationAttrs,
  PriceObservationModel,
  type PriceObservationRecord,
} from './deal.model';

// sanitizeFilter: operator objects are marked with trusted() individually (see product.repository).

export type DealTiming = 'current' | 'upcoming';
export type DealSort = 'price_asc' | 'discount_desc' | 'savings_desc' | 'newest' | 'expiring_soon' | 'name_asc';

/** Live deals of one city, with the visibility rules of retailers, stores, products and categories. */
export interface DealPublicFilter {
  cityId: Types.ObjectId;
  countryCode: string;
  now: Date;
  timing: DealTiming;
  visibleCategoryIds: Types.ObjectId[];
  visibleSubcategoryIds: Types.ObjectId[];
  hiddenRetailerIds: Types.ObjectId[];
  hiddenStoreIds: Types.ObjectId[];
  categoryId?: Types.ObjectId | undefined;
  subcategoryId?: Types.ObjectId | undefined;
  retailerId?: Types.ObjectId | undefined;
  /** Offers available at a store: its own, plus its retailer's offers covering the city. */
  store?: { id: Types.ObjectId; retailerId: Types.ObjectId } | undefined;
  brandKey?: string | undefined;
  minDiscount?: number | undefined;
  maxPriceMinor?: number | undefined;
  expiresBefore?: Date | undefined;
  promotionType?: PromotionType | undefined;
  excludePromotionType?: PromotionType | undefined;
  searchPatterns?: RegExp[] | undefined;
  productId?: Types.ObjectId | undefined;
  productIds?: Types.ObjectId[] | undefined;
  onlyWithDiscount?: boolean | undefined;
  onlyWithExpiry?: boolean | undefined;
  flyerId?: Types.ObjectId | undefined;
}

export interface DealAdminFilter {
  status?: DealStatus | undefined;
  retailerId?: Types.ObjectId | undefined;
  cityId?: Types.ObjectId | undefined;
  productId?: Types.ObjectId | undefined;
  flyerId?: Types.ObjectId | undefined;
  /** Matches the product name or brand. */
  textPattern?: RegExp | undefined;
}

const FAR_FUTURE = new Date(8_640_000_000_000_000);

function publicQuery(filter: DealPublicFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {
    cityIds: filter.cityId,
    status: 'active',
    'product.visible': true,
    'product.countryCodes': filter.countryCode,
    'product.categoryId': trusted({ $in: filter.visibleCategoryIds }),
    retailerId: trusted({ $nin: filter.hiddenRetailerIds }),
    storeId: trusted({ $nin: filter.hiddenStoreIds }),
  };
  const and: Record<string, unknown>[] = [
    { $or: [{ 'product.subcategoryId': null }, { 'product.subcategoryId': trusted({ $in: filter.visibleSubcategoryIds }) }] },
    { $or: [{ expiresAt: null }, { expiresAt: trusted({ $gt: filter.now }) }] },
  ];
  if (filter.timing === 'current') and.push({ $or: [{ startsAt: null }, { startsAt: trusted({ $lte: filter.now }) }] });
  else and.push({ startsAt: trusted({ $gt: filter.now }) });
  if (filter.categoryId) and.push({ 'product.categoryId': filter.categoryId });
  if (filter.subcategoryId) and.push({ 'product.subcategoryId': filter.subcategoryId });
  if (filter.retailerId) and.push({ retailerId: filter.retailerId });
  if (filter.store) and.push({ $or: [{ storeId: filter.store.id }, { storeId: null, retailerId: filter.store.retailerId }] });
  if (filter.brandKey) and.push({ 'product.brandKey': filter.brandKey });
  if (filter.minDiscount !== undefined) and.push({ discountPercentage: trusted({ $gte: filter.minDiscount }) });
  if (filter.maxPriceMinor !== undefined) and.push({ effectivePriceMinor: trusted({ $lte: filter.maxPriceMinor }) });
  if (filter.expiresBefore) and.push({ expiresAt: trusted({ $ne: null, $lte: filter.expiresBefore }) });
  if (filter.promotionType) and.push({ promotionType: filter.promotionType });
  if (filter.excludePromotionType) and.push({ promotionType: trusted({ $ne: filter.excludePromotionType }) });
  if (filter.searchPatterns && filter.searchPatterns.length > 0) and.push({ 'product.searchTokens': trusted({ $all: filter.searchPatterns }) });
  if (filter.productId) and.push({ productId: filter.productId });
  if (filter.productIds) and.push({ productId: trusted({ $in: filter.productIds }) });
  if (filter.onlyWithDiscount) and.push({ discountPercentage: trusted({ $ne: null }) });
  if (filter.onlyWithExpiry) and.push({ expiresAt: trusted({ $ne: null }) });
  if (filter.flyerId) and.push({ 'source.flyerId': filter.flyerId });
  query.$and = and;
  return query;
}

function sortStage(sort: DealSort): Record<string, 1 | -1> {
  switch (sort) {
    case 'price_asc':
      return { effectivePriceMinor: 1, _id: 1 };
    case 'discount_desc':
      return { _discountSort: -1, effectivePriceMinor: 1, _id: 1 };
    case 'savings_desc':
      return { _savingsSort: -1, _discountSort: -1, _id: 1 };
    case 'newest':
      return { publishedAt: -1, _id: -1 };
    case 'expiring_soon':
      return { _expiresSort: 1, effectivePriceMinor: 1, _id: 1 };
    case 'name_asc':
      return { 'product.name': 1, effectivePriceMinor: 1, _id: 1 };
  }
}

function adminQuery(filter: DealAdminFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (filter.retailerId) query.retailerId = filter.retailerId;
  if (filter.cityId) query.cityIds = filter.cityId;
  if (filter.productId) query.productId = filter.productId;
  if (filter.flyerId) query['source.flyerId'] = filter.flyerId;
  if (filter.textPattern) {
    query.$or = [{ 'product.name': trusted({ $regex: filter.textPattern }) }, { 'product.brand': trusted({ $regex: filter.textPattern }) }];
  }
  return query;
}

export class DealRepository {
  findById(id: Types.ObjectId | string): Promise<DealRecord | null> {
    return DealModel.findById(id).lean<DealRecord>().exec();
  }

  findByDedupeKey(key: string): Promise<DealRecord | null> {
    return DealModel.findOne({ dedupeKey: key }).lean<DealRecord>().exec();
  }

  async create(attrs: Omit<DealAttrs, 'createdAt' | 'updatedAt'>): Promise<DealRecord> {
    const created = await DealModel.create(attrs);
    return created.toObject<DealRecord>();
  }

  /** Updates a deal; with `history`, appends a status change. */
  update(id: Types.ObjectId, set: Partial<DealAttrs>, history?: DealStatusChange): Promise<DealRecord | null> {
    const update: Record<string, unknown> = { $set: set };
    if (history) update.$push = { statusHistory: { $each: [history], $slice: -50 } };
    return DealModel.findByIdAndUpdate(id, update, { returnDocument: 'after', runValidators: true }).lean<DealRecord>().exec();
  }

  /** Applies a status change only if the deal is still in one of `from` (first decision wins). */
  transition(id: Types.ObjectId, from: readonly DealStatus[], set: Partial<DealAttrs>, history: DealStatusChange): Promise<DealRecord | null> {
    return DealModel.findOneAndUpdate(
      { _id: id, status: trusted({ $in: [...from] }) },
      { $set: set, $push: { statusHistory: { $each: [history], $slice: -50 } } },
      { returnDocument: 'after', runValidators: true },
    )
      .lean<DealRecord>()
      .exec();
  }

  async deleteById(id: Types.ObjectId): Promise<boolean> {
    return (await DealModel.deleteOne({ _id: id }).exec()).deletedCount > 0;
  }

  // ------------------------------------------------------------ public reads

  async listPublic(filter: DealPublicFilter, sort: DealSort, skip: number, limit: number): Promise<DealRecord[]> {
    const pipeline: PipelineStage[] = [
      { $match: publicQuery(filter) },
      {
        $addFields: {
          _expiresSort: { $ifNull: ['$expiresAt', FAR_FUTURE] },
          _discountSort: { $ifNull: ['$discountPercentage', -1] },
          _savingsSort: { $ifNull: ['$savingsMinor', -1] },
        },
      },
      { $sort: sortStage(sort) },
      { $skip: skip },
      { $limit: limit },
      { $project: { _expiresSort: 0, _discountSort: 0, _savingsSort: 0 } },
    ];
    const aggregate = DealModel.aggregate<DealRecord>(pipeline);
    // Case-insensitive ordering for names only: a collation on other queries would bypass the indexes.
    return (sort === 'name_asc' ? aggregate.collation({ locale: 'en', strength: 2 }) : aggregate).exec();
  }

  /**
   * The cheapest matching deal per product and how many match, in one query (search results).
   * Per-lb prices are compared per kg, like the product offers table.
   */
  async cheapestPerProduct(filter: DealPublicFilter): Promise<{ deal: DealRecord; count: number }[]> {
    const rows = await DealModel.aggregate<{ _id: Types.ObjectId; deal: DealRecord & { _comparable?: number }; count: number }>([
      { $match: publicQuery(filter) },
      {
        $addFields: {
          _comparable: {
            $cond: [{ $eq: ['$priceUnit', 'lb'] }, { $divide: [{ $multiply: ['$effectivePriceMinor', 1000] }, Number(GRAMS_PER_POUND)] }, '$effectivePriceMinor'],
          },
        },
      },
      { $sort: { _comparable: 1, _id: 1 } },
      { $group: { _id: '$productId', deal: { $first: '$$ROOT' }, count: { $sum: 1 } } },
    ]).exec();
    return rows.map(({ deal, count }) => {
      const { _comparable: _ignored, ...record } = deal;
      return { deal: record as DealRecord, count };
    });
  }

  countPublic(filter: DealPublicFilter): Promise<number> {
    return DealModel.countDocuments(publicQuery(filter)).exec();
  }

  /** Counts per retailer, category, subcategory and brand among a city's live deals (filter choices). */
  async facets(filter: DealPublicFilter): Promise<{
    retailers: { id: Types.ObjectId; count: number }[];
    categories: { id: Types.ObjectId; count: number }[];
    subcategories: { id: Types.ObjectId; count: number }[];
    brands: { key: string; brand: string; count: number }[];
  }> {
    const [result] = await DealModel.aggregate<{
      retailers: { _id: Types.ObjectId; count: number }[];
      categories: { _id: Types.ObjectId; count: number }[];
      subcategories: { _id: Types.ObjectId; count: number }[];
      brands: { _id: string; brand: string; count: number }[];
    }>([
      { $match: publicQuery(filter) },
      {
        $facet: {
          retailers: [{ $group: { _id: '$retailerId', count: { $sum: 1 } } }],
          categories: [{ $group: { _id: '$product.categoryId', count: { $sum: 1 } } }],
          subcategories: [{ $match: { 'product.subcategoryId': { $ne: null } } }, { $group: { _id: '$product.subcategoryId', count: { $sum: 1 } } }],
          brands: [
            { $match: { 'product.brandKey': { $ne: null } } },
            { $group: { _id: '$product.brandKey', brand: { $first: '$product.brand' }, count: { $sum: 1 } } },
            { $sort: { count: -1, brand: 1 } },
            { $limit: 100 },
          ],
        },
      },
    ]).exec();
    return {
      retailers: (result?.retailers ?? []).map((row) => ({ id: row._id, count: row.count })),
      categories: (result?.categories ?? []).map((row) => ({ id: row._id, count: row.count })),
      subcategories: (result?.subcategories ?? []).map((row) => ({ id: row._id, count: row.count })),
      brands: (result?.brands ?? []).map((row) => ({ key: row._id, brand: row.brand, count: row.count })),
    };
  }

  // ------------------------------------------------------------ admin reads

  listAdmin(filter: DealAdminFilter, skip: number, limit: number): Promise<DealRecord[]> {
    return DealModel.find(adminQuery(filter)).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean<DealRecord[]>().exec();
  }

  countAdmin(filter: DealAdminFilter): Promise<number> {
    return DealModel.countDocuments(adminQuery(filter)).exec();
  }

  async countByStatus(): Promise<Record<DealStatus, number>> {
    const rows = await DealModel.aggregate<{ _id: DealStatus; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]).exec();
    const counts: Record<DealStatus, number> = { pending_review: 0, active: 0, expired: 0, stale: 0, unverified: 0, rejected: 0 };
    for (const row of rows) counts[row._id] = row.count;
    return counts;
  }

  countByProduct(productId: Types.ObjectId): Promise<number> {
    return DealModel.countDocuments({ productId }).exec();
  }

  /** Deals taken from each flyer, by status (admin flyer list and page). */
  async countByFlyerIds(flyerIds: readonly Types.ObjectId[]): Promise<Map<string, Partial<Record<DealStatus, number>>>> {
    if (flyerIds.length === 0) return new Map();
    const rows = await DealModel.aggregate<{ _id: { flyerId: Types.ObjectId; status: DealStatus }; count: number }>([
      { $match: { 'source.flyerId': { $in: [...flyerIds] } } },
      { $group: { _id: { flyerId: '$source.flyerId', status: '$status' }, count: { $sum: 1 } } },
    ]).exec();
    const counts = new Map<string, Partial<Record<DealStatus, number>>>();
    for (const row of rows) {
      const key = row._id.flyerId.toString();
      counts.set(key, { ...counts.get(key), [row._id.status]: row.count });
    }
    return counts;
  }

  findByProduct(productId: Types.ObjectId): Promise<DealRecord[]> {
    return DealModel.find({ productId }).lean<DealRecord[]>().exec();
  }

  // ------------------------------------------------------------ lifecycle jobs

  /** Deals whose offer period has ended become expired (unpublished ones too: they can no longer go live). */
  async expireEnded(now: Date): Promise<number> {
    const result = await DealModel.updateMany(
      { status: trusted({ $in: ['pending_review', 'active', 'stale', 'unverified'] }), expiresAt: trusted({ $ne: null, $lte: now }) },
      {
        $set: { status: 'expired' },
        $push: { statusHistory: { $each: [{ status: 'expired', at: now, by: null, note: 'The offer period ended' }], $slice: -50 } },
      },
    ).exec();
    return result.modifiedCount;
  }

  /** Live deals not re-verified since `verifiedBefore` become stale (no longer shown as current offers). */
  async markStale(verifiedBefore: Date, now: Date, scope: Record<string, unknown> = {}, note = 'Not re-verified in time'): Promise<number> {
    const result = await DealModel.updateMany(
      { ...scope, status: 'active', lastVerifiedAt: trusted({ $lt: verifiedBefore }) },
      {
        $set: { status: 'stale' },
        $push: { statusHistory: { $each: [{ status: 'stale', at: now, by: null, note }], $slice: -50 } },
      },
    ).exec();
    return result.modifiedCount;
  }

  /** Sources with live collected deals (per-source staleness). */
  async activeCollectedSourceIds(): Promise<Types.ObjectId[]> {
    const ids: unknown[] = await DealModel.distinct('source.sourceId', { status: 'active', 'source.sourceId': trusted({ $ne: null }) }).exec();
    return ids.filter((id): id is Types.ObjectId => id instanceof Types.ObjectId);
  }

  /**
   * An earlier price of the same offer at a source is replaced: its deal ends now (its dedupe key
   * is released so the same price can return later as a new deal).
   */
  async supersedeCollected(sourceId: Types.ObjectId, externalId: string, now: Date, note: string): Promise<number> {
    const result = await DealModel.updateMany(
      { 'source.sourceId': sourceId, 'source.externalId': externalId, status: trusted({ $in: ['pending_review', 'active', 'stale', 'unverified'] }) },
      {
        $set: { status: 'expired', dedupeKey: null },
        $push: { statusHistory: { $each: [{ status: 'expired', at: now, by: null, note }], $slice: -50 } },
      },
    ).exec();
    return result.modifiedCount;
  }

  // ------------------------------------------------------------ catalogue upkeep

  /** Copies a product's current facts onto all of its deals. */
  async syncProductFacets(productId: Types.ObjectId, facets: DealProductFacets): Promise<number> {
    const result = await DealModel.updateMany({ productId }, { $set: { product: facets } }).exec();
    return result.modifiedCount;
  }

  async moveSubcategory(subcategoryId: Types.ObjectId, categoryId: Types.ObjectId): Promise<void> {
    await DealModel.updateMany({ 'product.subcategoryId': subcategoryId }, { $set: { 'product.categoryId': categoryId } }).exec();
  }

  async promoteSubcategory(subcategoryId: Types.ObjectId): Promise<void> {
    await DealModel.updateMany(
      { 'product.subcategoryId': subcategoryId },
      { $set: { 'product.categoryId': subcategoryId, 'product.subcategoryId': null } },
    ).exec();
  }

  async demoteCategory(categoryId: Types.ObjectId, parentId: Types.ObjectId): Promise<void> {
    await DealModel.updateMany(
      { 'product.categoryId': categoryId, 'product.subcategoryId': null },
      { $set: { 'product.categoryId': parentId, 'product.subcategoryId': categoryId } },
    ).exec();
  }

  // ------------------------------------------------------------ price observations

  async recordObservation(attrs: PriceObservationAttrs): Promise<void> {
    await PriceObservationModel.create(attrs);
  }

  async lastObservationAt(dealId: Types.ObjectId): Promise<Date | null> {
    const last = await PriceObservationModel.findOne({ dealId }).sort({ observedAt: -1 }).select({ observedAt: 1 }).lean<{ observedAt: Date }>().exec();
    return last?.observedAt ?? null;
  }

  observationsForProduct(productId: Types.ObjectId, cityId: Types.ObjectId, since: Date): Promise<PriceObservationRecord[]> {
    return PriceObservationModel.find({ productId, cityIds: cityId, observedAt: trusted({ $gte: since }) })
      .sort({ observedAt: 1, _id: 1 })
      .limit(1000)
      .lean<PriceObservationRecord[]>()
      .exec();
  }

  async repointObservations(fromProductId: Types.ObjectId, toProductId: Types.ObjectId): Promise<void> {
    await PriceObservationModel.updateMany({ productId: fromProductId }, { $set: { productId: toProductId } }).exec();
  }
}

export const dealRepository = new DealRepository();

export function objectIdOrNull(value: Types.ObjectId | string | null | undefined): Types.ObjectId | null {
  if (!value) return null;
  return typeof value === 'string' ? new Types.ObjectId(value) : value;
}
