import { trusted, type Types } from 'mongoose';
import { type RetailerAttrs, RetailerModel, type RetailerRecord } from './retailer.model';

export interface RetailerAdminFilter {
  countryId?: Types.ObjectId | undefined;
  /** Case-insensitive name match. */
  namePattern?: RegExp | undefined;
  archived?: boolean | undefined;
  enabled?: boolean | undefined;
  integrationStatus?: string | undefined;
}

export type RetailerSort = 'name_asc' | 'updated_desc';

function buildAdminQuery(filter: RetailerAdminFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (filter.countryId) query.countryId = filter.countryId;
  if (filter.namePattern) query.name = trusted({ $regex: filter.namePattern });
  if (filter.archived === true) query.archivedAt = trusted({ $ne: null });
  if (filter.archived === false) query.archivedAt = null;
  if (filter.enabled !== undefined) query.enabled = filter.enabled;
  if (filter.integrationStatus) query.integrationStatus = filter.integrationStatus;
  return query;
}

export class RetailerRepository {
  findById(id: Types.ObjectId | string): Promise<RetailerRecord | null> {
    return RetailerModel.findById(id).lean<RetailerRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<RetailerRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return RetailerModel.find({ _id: trusted({ $in: ids }) }).lean<RetailerRecord[]>().exec();
  }

  findByCountryAndSlug(countryId: Types.ObjectId, slug: string): Promise<RetailerRecord | null> {
    return RetailerModel.findOne({ countryId, slug }).lean<RetailerRecord>().exec();
  }

  /** Retailers of a country that are hidden from the public site (disabled or archived). */
  async findHiddenIdsByCountry(countryId: Types.ObjectId): Promise<Types.ObjectId[]> {
    const rows = await RetailerModel.find({ countryId, $or: [{ enabled: false }, { archivedAt: trusted({ $ne: null }) }] })
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  /** Retailers shown on the public site in a country: enabled and not archived. */
  findVisibleByCountry(countryId: Types.ObjectId): Promise<RetailerRecord[]> {
    return RetailerModel.find({ countryId, enabled: true, archivedAt: null }).sort({ name: 1 }).lean<RetailerRecord[]>().exec();
  }

  async create(attrs: Omit<RetailerAttrs, 'createdAt' | 'updatedAt'>): Promise<RetailerRecord> {
    const created = await RetailerModel.create(attrs);
    return created.toObject<RetailerRecord>();
  }

  updateById(id: Types.ObjectId, set: Partial<RetailerAttrs>): Promise<RetailerRecord | null> {
    return RetailerModel.findByIdAndUpdate(id, { $set: set }, { returnDocument: 'after', runValidators: true })
      .lean<RetailerRecord>()
      .exec();
  }

  async deleteById(id: Types.ObjectId): Promise<boolean> {
    const result = await RetailerModel.deleteOne({ _id: id }).exec();
    return result.deletedCount > 0;
  }

  listAdmin(filter: RetailerAdminFilter, sort: RetailerSort, skip: number, limit: number): Promise<RetailerRecord[]> {
    const order: Record<string, 1 | -1> = sort === 'updated_desc' ? { updatedAt: -1, _id: -1 } : { name: 1, _id: 1 };
    return RetailerModel.find(buildAdminQuery(filter))
      .collation({ locale: 'en', strength: 2 })
      .sort(order)
      .skip(skip)
      .limit(limit)
      .lean<RetailerRecord[]>()
      .exec();
  }

  countAdmin(filter: RetailerAdminFilter): Promise<number> {
    return RetailerModel.countDocuments(buildAdminQuery(filter)).exec();
  }

  async countSummary(): Promise<{ total: number; enabled: number; archived: number }> {
    const [total, enabled, archived] = await Promise.all([
      RetailerModel.countDocuments({}).exec(),
      RetailerModel.countDocuments({ enabled: true, archivedAt: null }).exec(),
      RetailerModel.countDocuments({ archivedAt: trusted({ $ne: null }) }).exec(),
    ]);
    return { total, enabled, archived };
  }
}

export const retailerRepository = new RetailerRepository();
