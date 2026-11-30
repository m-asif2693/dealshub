import { trusted, type Types } from 'mongoose';
import { escapeRegExp } from '../../utils/regex';
import type { PermissionStatus } from './source-rules';
import { type SourceAttrs, SourceModel, type SourceRecord } from './source.model';

// sanitizeFilter: operator objects are marked with trusted() individually (see product.repository).

export interface SourceAdminFilter {
  q?: string | undefined;
  retailerId?: Types.ObjectId | undefined;
  enabled?: boolean | undefined;
  permissionStatus?: PermissionStatus | undefined;
}

function adminQuery(filter: SourceAdminFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (filter.q) query.name = trusted({ $regex: new RegExp(escapeRegExp(filter.q), 'i') });
  if (filter.retailerId) query.retailerId = filter.retailerId;
  if (filter.enabled !== undefined) query.enabled = filter.enabled;
  if (filter.permissionStatus) query['permission.status'] = filter.permissionStatus;
  return query;
}

export class SourceRepository {
  findById(id: Types.ObjectId | string): Promise<SourceRecord | null> {
    return SourceModel.findById(id).lean<SourceRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<SourceRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return SourceModel.find({ _id: trusted({ $in: [...ids] }) }).lean<SourceRecord[]>().exec();
  }

  findBySlug(slug: string): Promise<SourceRecord | null> {
    return SourceModel.findOne({ slug }).lean<SourceRecord>().exec();
  }

  /** Every source's schedule state (the worker reconciles job schedulers with it). */
  findSchedules(): Promise<Pick<SourceRecord, '_id' | 'enabled' | 'schedule'>[]> {
    return SourceModel.find({}).select({ enabled: 1, schedule: 1 }).lean<Pick<SourceRecord, '_id' | 'enabled' | 'schedule'>[]>().exec();
  }

  findEnabled(): Promise<SourceRecord[]> {
    return SourceModel.find({ enabled: true }).lean<SourceRecord[]>().exec();
  }

  /** Sources whose approved permission lets expired flyers stay listed (spec 11.2). */
  async findIdsAllowingFlyerHistory(countryId: Types.ObjectId): Promise<Types.ObjectId[]> {
    const rows = await SourceModel.find({
      countryId,
      'permission.status': 'approved',
      'permission.redistributionAllowed': true,
      'permission.historicalAccessAllowed': true,
    })
      .select({ _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  findByRetailer(retailerId: Types.ObjectId): Promise<SourceRecord[]> {
    return SourceModel.find({ retailerId }).sort({ name: 1 }).lean<SourceRecord[]>().exec();
  }

  async create(attrs: Omit<SourceAttrs, 'createdAt' | 'updatedAt'>): Promise<SourceRecord> {
    const created = await SourceModel.create(attrs);
    return created.toObject<SourceRecord>();
  }

  updateById(id: Types.ObjectId, set: Partial<SourceAttrs> | Record<string, unknown>, inc?: Record<string, number>): Promise<SourceRecord | null> {
    const update: Record<string, unknown> = { $set: set };
    if (inc) update.$inc = inc;
    return SourceModel.findByIdAndUpdate(id, update, { returnDocument: 'after', runValidators: true }).lean<SourceRecord>().exec();
  }

  async deleteById(id: Types.ObjectId): Promise<boolean> {
    return (await SourceModel.deleteOne({ _id: id }).exec()).deletedCount > 0;
  }

  listAdmin(filter: SourceAdminFilter, skip: number, limit: number): Promise<SourceRecord[]> {
    return SourceModel.find(adminQuery(filter)).sort({ name: 1, _id: 1 }).skip(skip).limit(limit).lean<SourceRecord[]>().exec();
  }

  countAdmin(filter: SourceAdminFilter): Promise<number> {
    return SourceModel.countDocuments(adminQuery(filter)).exec();
  }

  async summary(): Promise<{ total: number; enabled: number; approved: number; failing: number; awaitingDecision: number }> {
    const [total, enabled, approved, failing, awaitingDecision] = await Promise.all([
      SourceModel.countDocuments({}).exec(),
      SourceModel.countDocuments({ enabled: true }).exec(),
      SourceModel.countDocuments({ 'permission.status': 'approved' }).exec(),
      SourceModel.countDocuments({ enabled: true, consecutiveFailures: trusted({ $gt: 0 }) }).exec(),
      SourceModel.countDocuments({ 'permission.status': 'pending' }).exec(),
    ]);
    return { total, enabled, approved, failing, awaitingDecision };
  }
}

export const sourceRepository = new SourceRepository();
