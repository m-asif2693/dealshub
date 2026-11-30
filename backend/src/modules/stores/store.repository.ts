import { trusted, Types } from 'mongoose';
import { type StoreAttrs, StoreModel, type StoreRecord } from './store.model';

export interface StoreAdminFilter {
  retailerId?: Types.ObjectId | undefined;
  cityId?: Types.ObjectId | undefined;
  namePattern?: RegExp | undefined;
  archived?: boolean | undefined;
  enabled?: boolean | undefined;
}

function buildAdminQuery(filter: StoreAdminFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (filter.retailerId) query.retailerId = filter.retailerId;
  if (filter.cityId) query.cityId = filter.cityId;
  if (filter.namePattern) query.name = trusted({ $regex: filter.namePattern });
  if (filter.archived === true) query.archivedAt = trusted({ $ne: null });
  if (filter.archived === false) query.archivedAt = null;
  if (filter.enabled !== undefined) query.enabled = filter.enabled;
  return query;
}

/** Stores visible to the public in a city, limited to the given (visible) retailers. */
function visibleQuery(cityId: Types.ObjectId, retailerIds: readonly Types.ObjectId[]): Record<string, unknown> {
  return { cityId, enabled: true, archivedAt: null, retailerId: trusted({ $in: retailerIds }) };
}

export class StoreRepository {
  findById(id: Types.ObjectId | string): Promise<StoreRecord | null> {
    return StoreModel.findById(id).lean<StoreRecord>().exec();
  }

  /** A retailer's store by the id the retailer's own systems use (collected offers). */
  findByRetailerAndExternalId(retailerId: Types.ObjectId, externalStoreId: string): Promise<StoreRecord | null> {
    return StoreModel.findOne({ retailerId, externalStoreId }).lean<StoreRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<StoreRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return StoreModel.find({ _id: trusted({ $in: [...ids] }) }).lean<StoreRecord[]>().exec();
  }

  /** Stores of a city that are hidden from the public site (disabled or archived). */
  async findHiddenIdsInCity(cityId: Types.ObjectId): Promise<Types.ObjectId[]> {
    const rows = await StoreModel.find({ cityId, $or: [{ enabled: false }, { archivedAt: trusted({ $ne: null }) }] })
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  async create(attrs: Omit<StoreAttrs, 'createdAt' | 'updatedAt'>): Promise<StoreRecord> {
    const created = await StoreModel.create(attrs);
    return created.toObject<StoreRecord>();
  }

  updateById(id: Types.ObjectId, set: Partial<StoreAttrs>): Promise<StoreRecord | null> {
    return StoreModel.findByIdAndUpdate(id, { $set: set }, { returnDocument: 'after', runValidators: true })
      .lean<StoreRecord>()
      .exec();
  }

  countByRetailer(retailerId: Types.ObjectId): Promise<number> {
    return StoreModel.countDocuments({ retailerId }).exec();
  }

  /** Number of stores (all states) per retailer, for admin lists. */
  async countByRetailerIds(retailerIds: readonly Types.ObjectId[]): Promise<Map<string, number>> {
    if (retailerIds.length === 0) return new Map();
    const rows = await StoreModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { retailerId: { $in: [...retailerIds] } } },
      { $group: { _id: '$retailerId', count: { $sum: 1 } } },
    ]).exec();
    return new Map(rows.map((row) => [row._id.toString(), row.count]));
  }

  /** Number of publicly visible stores per retailer in a city. */
  async countVisibleByRetailerInCity(
    cityId: Types.ObjectId,
    retailerIds: readonly Types.ObjectId[],
  ): Promise<Map<string, number>> {
    if (retailerIds.length === 0) return new Map();
    const rows = await StoreModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { cityId: new Types.ObjectId(cityId), enabled: true, archivedAt: null, retailerId: { $in: [...retailerIds] } } },
      { $group: { _id: '$retailerId', count: { $sum: 1 } } },
    ]).exec();
    return new Map(rows.map((row) => [row._id.toString(), row.count]));
  }

  findVisibleInCity(
    cityId: Types.ObjectId,
    retailerIds: readonly Types.ObjectId[],
    skip: number,
    limit: number,
  ): Promise<StoreRecord[]> {
    if (retailerIds.length === 0) return Promise.resolve([]);
    return StoreModel.find(visibleQuery(cityId, retailerIds))
      .collation({ locale: 'en', strength: 2 })
      .sort({ name: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean<StoreRecord[]>()
      .exec();
  }

  countVisibleInCity(cityId: Types.ObjectId, retailerIds: readonly Types.ObjectId[]): Promise<number> {
    if (retailerIds.length === 0) return Promise.resolve(0);
    return StoreModel.countDocuments(visibleQuery(cityId, retailerIds)).exec();
  }

  findVisibleBySlug(
    cityId: Types.ObjectId,
    slug: string,
    retailerIds: readonly Types.ObjectId[],
  ): Promise<StoreRecord | null> {
    if (retailerIds.length === 0) return Promise.resolve(null);
    return StoreModel.findOne({ ...visibleQuery(cityId, retailerIds), slug }).lean<StoreRecord>().exec();
  }

  listAdmin(filter: StoreAdminFilter, skip: number, limit: number): Promise<StoreRecord[]> {
    return StoreModel.find(buildAdminQuery(filter))
      .collation({ locale: 'en', strength: 2 })
      .sort({ name: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean<StoreRecord[]>()
      .exec();
  }

  countAdmin(filter: StoreAdminFilter): Promise<number> {
    return StoreModel.countDocuments(buildAdminQuery(filter)).exec();
  }

  async countSummary(): Promise<{ total: number; enabled: number; archived: number }> {
    const [total, enabled, archived] = await Promise.all([
      StoreModel.countDocuments({}).exec(),
      StoreModel.countDocuments({ enabled: true, archivedAt: null }).exec(),
      StoreModel.countDocuments({ archivedAt: trusted({ $ne: null }) }).exec(),
    ]);
    return { total, enabled, archived };
  }
}

export const storeRepository = new StoreRepository();
