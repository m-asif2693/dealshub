import { trusted, type Types } from 'mongoose';

// sanitizeFilter: mark operator OBJECTS with trusted(). Mongoose clones arrays while building a
// query, which drops the marker, so trusted([...]) around an $and/$or list does not protect the
// operators inside it.
import type { NetUnit } from '../catalogue/normalization/size';
import { type ProductAttrs, ProductModel, type ProductRecord } from './product.model';

export type ProductStatusFilter = 'active' | 'archived' | 'merged' | 'all';

export interface ProductAdminFilter {
  /** Case-insensitive match on name or brand. */
  textPattern?: RegExp | undefined;
  gtin?: string | undefined;
  /** Matches products assigned to this category directly or as their subcategory. */
  categoryId?: Types.ObjectId | undefined;
  status: ProductStatusFilter;
  enabled?: boolean | undefined;
  countryCode?: string | undefined;
}

/** Products visible on the public site of one country. */
export interface ProductPublicFilter {
  countryCode: string;
  /** Visible top-level categories; products elsewhere are hidden. */
  visibleCategoryIds: Types.ObjectId[];
  /** Visible subcategories; products in hidden subcategories are hidden. */
  visibleSubcategoryIds: Types.ObjectId[];
  categoryId?: Types.ObjectId | undefined;
  subcategoryId?: Types.ObjectId | undefined;
  /** Every pattern must match one of the product's search words (prefix match). */
  searchPatterns?: RegExp[] | undefined;
  gtin?: string | undefined;
}

export type ProductSort = 'name_asc' | 'updated_desc' | 'created_desc';

const ACTIVE = { archivedAt: null, mergedIntoId: null };

function sortSpec(sort: ProductSort): Record<string, 1 | -1> {
  if (sort === 'updated_desc') return { updatedAt: -1, _id: -1 };
  if (sort === 'created_desc') return { createdAt: -1, _id: -1 };
  return { name: 1, _id: 1 };
}

function buildAdminQuery(filter: ProductAdminFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  const and: Record<string, unknown>[] = [];
  if (filter.status === 'active') Object.assign(query, ACTIVE);
  if (filter.status === 'archived') Object.assign(query, { archivedAt: trusted({ $ne: null }), mergedIntoId: null });
  if (filter.status === 'merged') query.mergedIntoId = trusted({ $ne: null });
  if (filter.enabled !== undefined) query.enabled = filter.enabled;
  if (filter.countryCode) query.countryCodes = filter.countryCode;
  if (filter.gtin) query['barcodes.gtin'] = filter.gtin;
  if (filter.categoryId) and.push({ $or: [{ categoryId: filter.categoryId }, { subcategoryId: filter.categoryId }] });
  if (filter.textPattern) {
    and.push({ $or: [{ name: trusted({ $regex: filter.textPattern }) }, { brand: trusted({ $regex: filter.textPattern }) }] });
  }
  if (and.length > 0) query.$and = and;
  return query;
}

function buildPublicQuery(filter: ProductPublicFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {
    ...ACTIVE,
    enabled: true,
    countryCodes: filter.countryCode,
    categoryId: trusted({ $in: filter.visibleCategoryIds }),
    $or: [{ subcategoryId: null }, { subcategoryId: trusted({ $in: filter.visibleSubcategoryIds }) }],
  };
  const and: Record<string, unknown>[] = [];
  if (filter.categoryId) and.push({ categoryId: filter.categoryId });
  if (filter.subcategoryId) and.push({ subcategoryId: filter.subcategoryId });
  if (filter.gtin) and.push({ 'barcodes.gtin': filter.gtin });
  if (filter.searchPatterns && filter.searchPatterns.length > 0) and.push({ searchTokens: trusted({ $all: filter.searchPatterns }) });
  if (and.length > 0) query.$and = and;
  return query;
}

export interface CandidateQuery {
  brandKey: string | null;
  size: { netValue: number; netUnit: NetUnit } | null;
  tokens: string[];
  gtins: string[];
  excludeIds: Types.ObjectId[];
  limit: number;
}

export class ProductRepository {
  findById(id: Types.ObjectId | string): Promise<ProductRecord | null> {
    return ProductModel.findById(id).lean<ProductRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<ProductRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return ProductModel.find({ _id: trusted({ $in: ids }) }).lean<ProductRecord[]>().exec();
  }

  findBySlug(slug: string): Promise<ProductRecord | null> {
    return ProductModel.findOne({ slug }).lean<ProductRecord>().exec();
  }

  async slugExists(slug: string): Promise<boolean> {
    return (await ProductModel.exists({ slug })) !== null;
  }

  /** Products (of any status) holding one of these barcodes. */
  findByGtins(gtins: readonly string[]): Promise<ProductRecord[]> {
    if (gtins.length === 0) return Promise.resolve([]);
    return ProductModel.find({ 'barcodes.gtin': trusted({ $in: gtins }) }).lean<ProductRecord[]>().exec();
  }

  async create(attrs: Omit<ProductAttrs, 'createdAt' | 'updatedAt'>): Promise<ProductRecord> {
    const created = await ProductModel.create(attrs);
    return created.toObject<ProductRecord>();
  }

  updateById(id: Types.ObjectId, set: Partial<ProductAttrs>): Promise<ProductRecord | null> {
    return ProductModel.findByIdAndUpdate(id, { $set: set }, { returnDocument: 'after', runValidators: true })
      .lean<ProductRecord>()
      .exec();
  }

  async deleteById(id: Types.ObjectId): Promise<boolean> {
    const result = await ProductModel.deleteOne({ _id: id }).exec();
    return result.deletedCount > 0;
  }

  listAdmin(filter: ProductAdminFilter, sort: ProductSort, skip: number, limit: number): Promise<ProductRecord[]> {
    return ProductModel.find(buildAdminQuery(filter))
      .collation({ locale: 'en', strength: 2 })
      .sort(sortSpec(sort))
      .skip(skip)
      .limit(limit)
      .lean<ProductRecord[]>()
      .exec();
  }

  countAdmin(filter: ProductAdminFilter): Promise<number> {
    return ProductModel.countDocuments(buildAdminQuery(filter)).exec();
  }

  listPublic(filter: ProductPublicFilter, sort: ProductSort, skip: number, limit: number): Promise<ProductRecord[]> {
    return ProductModel.find(buildPublicQuery(filter))
      .collation({ locale: 'en', strength: 2 })
      .sort(sortSpec(sort))
      .skip(skip)
      .limit(limit)
      .lean<ProductRecord[]>()
      .exec();
  }

  countPublic(filter: ProductPublicFilter): Promise<number> {
    return ProductModel.countDocuments(buildPublicQuery(filter)).exec();
  }

  async countSummary(): Promise<{ total: number; enabled: number; archived: number; merged: number }> {
    const [total, enabled, archived, merged] = await Promise.all([
      ProductModel.countDocuments({ mergedIntoId: null }).exec(),
      ProductModel.countDocuments({ ...ACTIVE, enabled: true }).exec(),
      ProductModel.countDocuments({ archivedAt: trusted({ $ne: null }), mergedIntoId: null }).exec(),
      ProductModel.countDocuments({ mergedIntoId: trusted({ $ne: null }) }).exec(),
    ]);
    return { total, enabled, archived, merged };
  }

  /** Non-merged products per category id (a product counts for its category and its subcategory). */
  async countByCategory(): Promise<Map<string, number>> {
    const rows = await ProductModel.aggregate<{ _id: { categoryId: Types.ObjectId; subcategoryId: Types.ObjectId | null }; count: number }>([
      { $match: { mergedIntoId: null } },
      { $group: { _id: { categoryId: '$categoryId', subcategoryId: '$subcategoryId' }, count: { $sum: 1 } } },
    ]).exec();
    const counts = new Map<string, number>();
    const add = (id: Types.ObjectId | null, count: number) => {
      if (!id) return;
      counts.set(id.toString(), (counts.get(id.toString()) ?? 0) + count);
    };
    for (const row of rows) {
      add(row._id.categoryId, row.count);
      add(row._id.subcategoryId, row.count);
    }
    return counts;
  }

  /** Visible products of a country grouped by (category, subcategory). */
  countVisibleByCategoryPair(countryCode: string): Promise<{ categoryId: Types.ObjectId; subcategoryId: Types.ObjectId | null; count: number }[]> {
    return ProductModel.aggregate<{ categoryId: Types.ObjectId; subcategoryId: Types.ObjectId | null; count: number }>([
      { $match: { ...ACTIVE, enabled: true, countryCodes: countryCode } },
      { $group: { _id: { categoryId: '$categoryId', subcategoryId: '$subcategoryId' }, count: { $sum: 1 } } },
      { $project: { _id: 0, categoryId: '$_id.categoryId', subcategoryId: '$_id.subcategoryId', count: 1 } },
    ]).exec();
  }

  /** Non-merged products assigned to a category or subcategory. */
  countInCategory(categoryId: Types.ObjectId): Promise<number> {
    return ProductModel.countDocuments({
      mergedIntoId: null,
      $or: [{ categoryId }, { subcategoryId: categoryId }],
    }).exec();
  }

  /** Non-merged products of a category that are sold in a country other than `countryCode`. */
  countInCategoryOutsideCountry(categoryId: Types.ObjectId, countryCode: string): Promise<number> {
    return ProductModel.countDocuments({
      mergedIntoId: null,
      $or: [{ categoryId }, { subcategoryId: categoryId }],
      countryCodes: trusted({ $elemMatch: { $ne: countryCode } }),
    }).exec();
  }

  /** Keeps products consistent when a subcategory moves to another top-level category. */
  async moveSubcategoryProducts(subcategoryId: Types.ObjectId, newCategoryId: Types.ObjectId): Promise<number> {
    const result = await ProductModel.updateMany({ subcategoryId }, { $set: { categoryId: newCategoryId } }).exec();
    return result.modifiedCount;
  }

  /** A subcategory became a top-level category: its products now sit directly in it. */
  async promoteSubcategoryProducts(subcategoryId: Types.ObjectId): Promise<number> {
    const result = await ProductModel.updateMany({ subcategoryId }, { $set: { categoryId: subcategoryId, subcategoryId: null } }).exec();
    return result.modifiedCount;
  }

  /** A top-level category (without subcategories) became a subcategory of `parentId`. */
  async demoteCategoryProducts(categoryId: Types.ObjectId, parentId: Types.ObjectId): Promise<number> {
    const result = await ProductModel.updateMany(
      { categoryId, subcategoryId: null },
      { $set: { categoryId: parentId, subcategoryId: categoryId } },
    ).exec();
    return result.modifiedCount;
  }

  /** Active products that may describe the same item: same barcode, same brand and/or size, shared words. */
  async findCandidates(query: CandidateQuery): Promise<ProductRecord[]> {
    const base = { ...ACTIVE, _id: trusted({ $nin: query.excludeIds }) };
    const queries: Promise<ProductRecord[]>[] = [];
    if (query.gtins.length > 0) {
      queries.push(ProductModel.find({ ...base, 'barcodes.gtin': trusted({ $in: query.gtins }) }).limit(query.limit).lean<ProductRecord[]>().exec());
    }
    if (query.brandKey && query.size) {
      queries.push(
        ProductModel.find({ ...base, 'identity.brandKey': query.brandKey, 'size.netUnit': query.size.netUnit, 'size.netValue': query.size.netValue })
          .limit(query.limit)
          .lean<ProductRecord[]>()
          .exec(),
      );
    }
    if (query.size && query.tokens.length > 0) {
      const tolerance = query.size.netValue * 0.01;
      queries.push(
        ProductModel.find({
          ...base,
          'size.netUnit': query.size.netUnit,
          'size.netValue': trusted({ $gte: query.size.netValue - tolerance, $lte: query.size.netValue + tolerance }),
          'identity.tokens': trusted({ $in: query.tokens }),
        })
          .limit(query.limit)
          .lean<ProductRecord[]>()
          .exec(),
      );
    }
    if (query.brandKey && query.tokens.length > 0) {
      queries.push(
        ProductModel.find({ ...base, 'identity.brandKey': query.brandKey, 'identity.tokens': trusted({ $in: query.tokens }) })
          .limit(query.limit)
          .lean<ProductRecord[]>()
          .exec(),
      );
    }
    if (!query.size && query.tokens.length > 0) {
      queries.push(
        ProductModel.find({ ...base, size: null, 'identity.tokens': trusted({ $in: query.tokens }) })
          .limit(query.limit)
          .lean<ProductRecord[]>()
          .exec(),
      );
    }
    const results = await Promise.all(queries);
    const unique = new Map<string, ProductRecord>();
    for (const record of results.flat()) unique.set(record._id.toString(), record);
    return [...unique.values()];
  }

  /** Brand spellings in use, most used first (for the product form's suggestions). */
  async distinctBrands(prefix: RegExp | undefined, limit: number): Promise<{ brand: string; productCount: number }[]> {
    const match: Record<string, unknown> = { mergedIntoId: null, brand: trusted({ $ne: null }) };
    if (prefix) match['identity.brandKey'] = trusted({ $regex: prefix });
    const rows = await ProductModel.aggregate<{ _id: string; brand: string; count: number }>([
      { $match: match },
      { $group: { _id: '$identity.brandKey', brand: { $first: '$brand' }, count: { $sum: 1 } } },
      { $sort: { count: -1, brand: 1 } },
      { $limit: limit },
    ]).exec();
    return rows.map((row) => ({ brand: row.brand, productCount: row.count }));
  }

  /** Every brand in use: normalised key -> most used spelling (for brand detection in listings). */
  async brandSpellings(): Promise<Map<string, string>> {
    const rows = await ProductModel.aggregate<{ _id: { key: string; brand: string }; count: number }>([
      { $match: { mergedIntoId: null, 'identity.brandKey': { $type: 'string' } } },
      { $group: { _id: { key: '$identity.brandKey', brand: '$brand' }, count: { $sum: 1 } } },
      { $sort: { count: -1, '_id.brand': 1 } },
    ]).exec();
    const spellings = new Map<string, string>();
    for (const row of rows) if (!spellings.has(row._id.key)) spellings.set(row._id.key, row._id.brand);
    return spellings;
  }

  /** Active products in _id order, for batch jobs. */
  findActiveBatch(afterId: Types.ObjectId | null, limit: number): Promise<ProductRecord[]> {
    const query: Record<string, unknown> = { ...ACTIVE };
    if (afterId) query._id = trusted({ $gt: afterId });
    return ProductModel.find(query).sort({ _id: 1 }).limit(limit).lean<ProductRecord[]>().exec();
  }

  countMergedInto(id: Types.ObjectId): Promise<number> {
    return ProductModel.countDocuments({ mergedIntoId: id }).exec();
  }

  /** How many products were merged into each of these products. */
  async countMergedIntoByIds(ids: readonly Types.ObjectId[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await ProductModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { mergedIntoId: { $in: ids } } },
      { $group: { _id: '$mergedIntoId', count: { $sum: 1 } } },
    ]).exec();
    return new Map(rows.map((row) => [row._id.toString(), row.count]));
  }

  /** Points products previously merged into `fromId` at `toId` (keeps merge chains one hop long). */
  async repointMerged(fromId: Types.ObjectId, toId: Types.ObjectId): Promise<number> {
    const result = await ProductModel.updateMany({ mergedIntoId: fromId }, { $set: { mergedIntoId: toId } }).exec();
    return result.modifiedCount;
  }
}

export const productRepository = new ProductRepository();
