import { trusted, type Types } from 'mongoose';
import { type FlyerStatus, type FlyerTiming, MAX_FLYER_PAGES } from './flyer-rules';
import { type FlyerAttrs, FlyerModel, type FlyerPage, type FlyerRecord, type FlyerStatusChange } from './flyer.model';

// sanitizeFilter: operator objects are marked with trusted() individually (see product.repository).

/** Published flyers of one city, with the visibility rules of retailers and stores. */
export interface FlyerPublicFilter {
  cityId: Types.ObjectId;
  now: Date;
  hiddenRetailerIds: Types.ObjectId[];
  hiddenStoreIds: Types.ObjectId[];
  timings: FlyerTiming[];
  /** Sources whose permission allows expired flyers to stay listed. */
  archiveSourceIds: Types.ObjectId[];
  retailerId?: Types.ObjectId | undefined;
  /** Flyers for a store: its own, plus its retailer's flyers covering the city. */
  store?: { id: Types.ObjectId; retailerId: Types.ObjectId } | undefined;
  /** Flyers valid at some point in [from, to). */
  overlaps?: { from: Date; to: Date } | undefined;
}

export interface FlyerAdminFilter {
  status?: FlyerStatus | undefined;
  timing?: FlyerTiming | undefined;
  now: Date;
  retailerId?: Types.ObjectId | undefined;
  sourceId?: Types.ObjectId | undefined;
  titlePattern?: RegExp | undefined;
}

function timingClause(timing: FlyerTiming, filter: Pick<FlyerPublicFilter, 'now' | 'archiveSourceIds'>): Record<string, unknown> {
  switch (timing) {
    case 'current':
      return { startsAt: trusted({ $lte: filter.now }), expiresAt: trusted({ $gt: filter.now }) };
    case 'upcoming':
      return { startsAt: trusted({ $gt: filter.now }) };
    case 'expired':
      return { expiresAt: trusted({ $lte: filter.now }), sourceId: trusted({ $in: filter.archiveSourceIds }) };
  }
}

function publicQuery(filter: FlyerPublicFilter): Record<string, unknown> {
  const and: Record<string, unknown>[] = [{ $or: filter.timings.map((timing) => timingClause(timing, filter)) }];
  if (filter.retailerId) and.push({ retailerId: filter.retailerId });
  if (filter.store) and.push({ $or: [{ storeId: filter.store.id }, { storeId: null, retailerId: filter.store.retailerId }] });
  if (filter.overlaps) and.push({ startsAt: trusted({ $lt: filter.overlaps.to }), expiresAt: trusted({ $gt: filter.overlaps.from }) });
  return {
    cityIds: filter.cityId,
    status: 'published',
    retailerId: trusted({ $nin: filter.hiddenRetailerIds }),
    storeId: trusted({ $nin: filter.hiddenStoreIds }),
    $and: and,
  };
}

function adminQuery(filter: FlyerAdminFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (filter.retailerId) query.retailerId = filter.retailerId;
  if (filter.sourceId) query.sourceId = filter.sourceId;
  if (filter.titlePattern) query.title = trusted({ $regex: filter.titlePattern });
  if (filter.timing === 'current') Object.assign(query, { startsAt: trusted({ $lte: filter.now }), expiresAt: trusted({ $gt: filter.now }) });
  if (filter.timing === 'upcoming') query.startsAt = trusted({ $gt: filter.now });
  if (filter.timing === 'expired') query.expiresAt = trusted({ $lte: filter.now });
  return query;
}

export type FlyerFacetRow = Pick<FlyerRecord, '_id' | 'retailerId' | 'storeId' | 'startDate' | 'expiryDate' | 'startsAt' | 'expiresAt'>;

export class FlyerRepository {
  findById(id: Types.ObjectId | string): Promise<FlyerRecord | null> {
    return FlyerModel.findById(id).lean<FlyerRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<FlyerRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return FlyerModel.find({ _id: trusted({ $in: [...ids] }) }).lean<FlyerRecord[]>().exec();
  }

  findBySlug(slug: string): Promise<FlyerRecord | null> {
    return FlyerModel.findOne({ slug }).lean<FlyerRecord>().exec();
  }

  async slugExists(slug: string): Promise<boolean> {
    return (await FlyerModel.exists({ slug })) !== null;
  }

  findBySourceAndExternalId(sourceId: Types.ObjectId, externalId: string): Promise<FlyerRecord | null> {
    return FlyerModel.findOne({ sourceId, externalId }).lean<FlyerRecord>().exec();
  }

  async create(attrs: Omit<FlyerAttrs, 'createdAt' | 'updatedAt'>): Promise<FlyerRecord> {
    const created = await FlyerModel.create(attrs);
    return created.toObject<FlyerRecord>();
  }

  /** Updates a flyer; with `history`, appends a status change. */
  update(id: Types.ObjectId, set: Partial<FlyerAttrs>, history?: FlyerStatusChange): Promise<FlyerRecord | null> {
    const update: Record<string, unknown> = { $set: set };
    if (history) update.$push = { statusHistory: { $each: [history], $slice: -50 } };
    return FlyerModel.findByIdAndUpdate(id, update, { returnDocument: 'after', runValidators: true }).lean<FlyerRecord>().exec();
  }

  /** Changes the status only if it is still one of `from` (concurrent decisions lose). */
  transition(id: Types.ObjectId, from: FlyerStatus[], set: Partial<FlyerAttrs>, history: FlyerStatusChange): Promise<FlyerRecord | null> {
    return FlyerModel.findOneAndUpdate(
      { _id: id, status: trusted({ $in: from }) },
      { $set: set, $push: { statusHistory: { $each: [history], $slice: -50 } } },
      { returnDocument: 'after', runValidators: true },
    )
      .lean<FlyerRecord>()
      .exec();
  }

  async deleteById(id: Types.ObjectId): Promise<boolean> {
    const result = await FlyerModel.deleteOne({ _id: id }).exec();
    return result.deletedCount === 1;
  }

  /** Appends a page unless the flyer already has the maximum (checked atomically). */
  addPage(id: Types.ObjectId, page: Omit<FlyerPage, '_id'>, by: Types.ObjectId | null): Promise<FlyerRecord | null> {
    return FlyerModel.findOneAndUpdate(
      { _id: id, [`pages.${MAX_FLYER_PAGES - 1}`]: trusted({ $exists: false }) },
      { $push: { pages: page }, $set: { updatedBy: by } },
      { returnDocument: 'after' },
    )
      .lean<FlyerRecord>()
      .exec();
  }

  removePage(id: Types.ObjectId, pageId: Types.ObjectId, by: Types.ObjectId | null): Promise<FlyerRecord | null> {
    return FlyerModel.findOneAndUpdate({ _id: id, 'pages._id': pageId }, { $pull: { pages: { _id: pageId } }, $set: { updatedBy: by } }, { returnDocument: 'after' })
      .lean<FlyerRecord>()
      .exec();
  }

  /** Replaces the page order; `expected` guards against a concurrent upload or removal. */
  reorderPages(id: Types.ObjectId, expected: Types.ObjectId[], pages: FlyerPage[], by: Types.ObjectId | null): Promise<FlyerRecord | null> {
    return FlyerModel.findOneAndUpdate(
      { _id: id, 'pages._id': trusted({ $all: expected }), pages: trusted({ $size: expected.length }) },
      { $set: { pages, updatedBy: by } },
      { returnDocument: 'after' },
    )
      .lean<FlyerRecord>()
      .exec();
  }

  listAdmin(filter: FlyerAdminFilter, skip: number, limit: number): Promise<FlyerRecord[]> {
    return FlyerModel.find(adminQuery(filter)).sort({ startsAt: -1, _id: -1 }).skip(skip).limit(limit).lean<FlyerRecord[]>().exec();
  }

  countAdmin(filter: FlyerAdminFilter): Promise<number> {
    return FlyerModel.countDocuments(adminQuery(filter)).exec();
  }

  async countByStatus(): Promise<Record<FlyerStatus, number>> {
    const rows = await FlyerModel.aggregate<{ _id: FlyerStatus; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]).exec();
    const counts: Record<FlyerStatus, number> = { draft: 0, published: 0, withdrawn: 0 };
    for (const row of rows) counts[row._id] = row.count;
    return counts;
  }

  countPublishedCurrent(now: Date): Promise<number> {
    return FlyerModel.countDocuments({ status: 'published', startsAt: trusted({ $lte: now }), expiresAt: trusted({ $gt: now }) }).exec();
  }

  /** Current first (ending soonest), then upcoming (starting soonest), then expired (newest first). */
  listPublic(filter: FlyerPublicFilter, skip: number, limit: number): Promise<FlyerRecord[]> {
    return FlyerModel.find(publicQuery(filter)).sort({ expiresAt: -1, startsAt: 1, _id: 1 }).skip(skip).limit(limit).lean<FlyerRecord[]>().exec();
  }

  countPublic(filter: FlyerPublicFilter): Promise<number> {
    return FlyerModel.countDocuments(publicQuery(filter)).exec();
  }

  findOnePublic(filter: FlyerPublicFilter, slug: string): Promise<FlyerRecord | null> {
    return FlyerModel.findOne({ ...publicQuery(filter), slug }).lean<FlyerRecord>().exec();
  }

  /** Compact rows for the filter choices of a city's flyer page. */
  facetRows(filter: FlyerPublicFilter, limit = 1000): Promise<FlyerFacetRow[]> {
    return FlyerModel.find(publicQuery(filter))
      .select({ retailerId: 1, storeId: 1, startDate: 1, expiryDate: 1, startsAt: 1, expiresAt: 1 })
      .limit(limit)
      .lean<FlyerFacetRow[]>()
      .exec();
  }
}

export const flyerRepository = new FlyerRepository();
