import { trusted, type Types } from 'mongoose';
import { type CategoryAttrs, CategoryModel, type CategoryRecord } from './category.model';

export class CategoryRepository {
  findById(id: Types.ObjectId | string): Promise<CategoryRecord | null> {
    return CategoryModel.findById(id).lean<CategoryRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<CategoryRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return CategoryModel.find({ _id: trusted({ $in: ids }) }).lean<CategoryRecord[]>().exec();
  }

  findBySlug(slug: string): Promise<CategoryRecord | null> {
    return CategoryModel.findOne({ slug }).lean<CategoryRecord>().exec();
  }

  /** Every category, parents before children, siblings in display order. */
  findAll(): Promise<CategoryRecord[]> {
    return CategoryModel.find({}).collation({ locale: 'en', strength: 2 }).sort({ sortOrder: 1, name: 1 }).lean<CategoryRecord[]>().exec();
  }

  /** Siblings in display order (parentId null = top-level categories). */
  findSiblings(parentId: Types.ObjectId | null): Promise<CategoryRecord[]> {
    return CategoryModel.find({ parentId })
      .collation({ locale: 'en', strength: 2 })
      .sort({ sortOrder: 1, name: 1, _id: 1 })
      .lean<CategoryRecord[]>()
      .exec();
  }

  countChildren(parentId: Types.ObjectId): Promise<number> {
    return CategoryModel.countDocuments({ parentId }).exec();
  }

  /** Children whose own country differs from `countryCode` (they would contradict a country-only parent). */
  findChildrenOutsideCountry(parentId: Types.ObjectId, countryCode: string): Promise<CategoryRecord[]> {
    return CategoryModel.find({ parentId, countryCode: trusted({ $nin: [null, countryCode] }) }).lean<CategoryRecord[]>().exec();
  }

  async nextSortOrder(parentId: Types.ObjectId | null): Promise<number> {
    const last = await CategoryModel.findOne({ parentId }).sort({ sortOrder: -1 }).select({ sortOrder: 1 }).lean<{ sortOrder: number }>().exec();
    return (last?.sortOrder ?? 0) + 10;
  }

  async create(attrs: Omit<CategoryAttrs, 'createdAt' | 'updatedAt'>): Promise<CategoryRecord> {
    const created = await CategoryModel.create(attrs);
    return created.toObject<CategoryRecord>();
  }

  updateById(id: Types.ObjectId, set: Partial<CategoryAttrs>): Promise<CategoryRecord | null> {
    return CategoryModel.findByIdAndUpdate(id, { $set: set }, { returnDocument: 'after', runValidators: true })
      .lean<CategoryRecord>()
      .exec();
  }

  async setSortOrders(orders: { id: Types.ObjectId; sortOrder: number }[]): Promise<void> {
    if (orders.length === 0) return;
    await CategoryModel.bulkWrite(
      orders.map(({ id, sortOrder }) => ({ updateOne: { filter: { _id: id }, update: { $set: { sortOrder } } } })),
    );
  }

  async deleteById(id: Types.ObjectId): Promise<boolean> {
    const result = await CategoryModel.deleteOne({ _id: id }).exec();
    return result.deletedCount > 0;
  }

  async countSummary(): Promise<{ total: number; enabled: number; topLevel: number }> {
    const [total, enabled, topLevel] = await Promise.all([
      CategoryModel.countDocuments({}).exec(),
      CategoryModel.countDocuments({ enabled: true }).exec(),
      CategoryModel.countDocuments({ parentId: null }).exec(),
    ]);
    return { total, enabled, topLevel };
  }
}

export const categoryRepository = new CategoryRepository();
