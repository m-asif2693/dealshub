import { Types } from 'mongoose';
import { repointShopperData } from './shopper-data-merge';
import { logger } from '../../config/logger';
import { AppError, ErrorCodes } from '../../utils/app-error';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import { containsPattern, escapeRegExp } from '../../utils/regex';
import { slugify } from '../../utils/slug';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import type { MatchSubject } from '../catalogue/matching/compare';
import { type MatchPreview, type MatchService, matchService, productSubject, type RankedMatch } from '../catalogue/matching/match.service';
import { type ListingReviewRepository, listingReviewRepository } from '../listing-reviews/listing-review.repository';
import { looksLikeBarcode, normalizeBarcode } from '../catalogue/normalization/gtin';
import { computeIdentity, searchTokens } from '../catalogue/normalization/identity';
import { parseSize } from '../catalogue/normalization/size';
import { foldText, tokenize } from '../catalogue/normalization/text';
import { type CategorySummaryDto, toCategorySummaryDto } from '../categories/category.dto';
import type { CategoryRecord } from '../categories/category.model';
import { type CategoryRepository, categoryRepository } from '../categories/category.repository';
import { type CategoryService, categoryService } from '../categories/category.service';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import { type DealCatalogueSync, dealCatalogueSync } from '../deals/deal-catalogue';
import { type DealRepository, dealRepository } from '../deals/deal.repository';
import { type LocationService, locationService } from '../locations/location.service';
import type { LocationContext } from '../locations/location.types';
import {
  type CatalogueImageUpload,
  deleteCatalogueImage,
  imageAuditSnapshot,
  storeCatalogueImage,
} from '../media/catalogue-image';
import type { MatchReviewSource } from '../match-reviews/match-review.model';
import { type MatchReviewRepository, matchReviewRepository } from '../match-reviews/match-review.repository';
import {
  type AdminProductContext,
  type AdminProductDto,
  productAuditSnapshot,
  productDisplayName,
  type ProductDto,
  type ProductSummaryDto,
  toAdminProductDto,
  toProductDto,
  toProductSummaryDto,
} from './product.dto';
import type { ProductAttrs, ProductBarcode, ProductRecord, ProductSize, SoldBy } from './product.model';
import { type ProductRepository, productRepository, type ProductStatusFilter } from './product.repository';

export interface ProductInput {
  name: string;
  slug?: string | undefined;
  brand?: string | null | undefined;
  description?: string | null | undefined;
  categoryId: string;
  soldBy: SoldBy;
  size?: string | null | undefined;
  barcodes: string[];
  countryCodes: string[];
  attributes: Record<string, string>;
  enabled: boolean;
}

export type ProductPatch = Partial<ProductInput>;

export interface AdminProductQuery {
  q?: string | undefined;
  categoryId?: string | undefined;
  status: ProductStatusFilter;
  enabled?: boolean | undefined;
  country?: string | undefined;
  sort: 'name_asc' | 'updated_desc' | 'created_desc';
  page: number;
  pageSize: number;
}

export interface PublicProductQuery {
  category?: string | undefined;
  q?: string | undefined;
  sort: 'name_asc' | 'newest';
  page: number;
  pageSize: number;
}

/** A catalogue product the matcher compared with something else, as shown to staff. */
export interface MatchCandidateDto {
  product: {
    id: string;
    displayName: string;
    slug: string;
    brand: string | null;
    size: string | null;
    barcodes: string[];
    archived: boolean;
    adminPath: string;
  };
  verdict: RankedMatch['comparison']['verdict'];
  method: RankedMatch['comparison']['method'];
  score: number;
  reasons: string[];
  differences: string[];
  conflicts: string[];
}

export interface MatchPreviewDto extends Omit<MatchPreview, 'matches'> {
  matches: MatchCandidateDto[];
}

/** Validated, normalised fields shared by create and update. */
interface PreparedProduct {
  name: string;
  brand: string | null;
  description: string | null;
  categoryId: Types.ObjectId;
  subcategoryId: Types.ObjectId | null;
  soldBy: SoldBy;
  size: ProductSize | null;
  barcodes: ProductBarcode[];
  attributes: Record<string, string>;
  countryCodes: string[];
  identity: ProductAttrs['identity'];
  searchTokens: string[];
}

const MAX_MERGE_HOPS = 5;
const MAX_SLUG_SUFFIX = 50;

export function toMatchCandidateDto(match: RankedMatch): MatchCandidateDto {
  const { product, comparison } = match;
  return {
    product: {
      id: product._id.toString(),
      displayName: productDisplayName(product),
      slug: product.slug,
      brand: product.brand,
      size: product.size?.display ?? null,
      barcodes: product.barcodes.map((barcode) => barcode.code),
      archived: product.archivedAt !== null,
      adminPath: `/admin/products/${product._id.toString()}`,
    },
    verdict: comparison.verdict,
    method: comparison.method,
    score: comparison.score,
    reasons: comparison.reasons,
    differences: comparison.differences,
    conflicts: comparison.conflicts,
  };
}

/** "Natrel" + "2% Milk" + "2 L" -> "natrel-2-percent-milk-2-l". */
export function productSlugBase(brand: string | null, name: string, sizeDisplay: string | null): string {
  const title = productDisplayName({ name, brand });
  return slugify(`${title} ${sizeDisplay ?? ''}`.replace(/%/g, ' percent ').replace(/×/g, ' x '));
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
}

function duplicateKeyPattern(error: unknown): Record<string, unknown> {
  return (error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
}

export class ProductService {
  constructor(
    private readonly products: ProductRepository = productRepository,
    private readonly categories: CategoryService = categoryService,
    private readonly categoryRecords: CategoryRepository = categoryRepository,
    private readonly reviews: MatchReviewRepository = matchReviewRepository,
    private readonly matcher: MatchService = matchService,
    private readonly countries: CountryRepository = countryRepository,
    private readonly locations: LocationService = locationService,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
    private readonly dealSync: DealCatalogueSync = dealCatalogueSync,
    private readonly dealRecords: DealRepository = dealRepository,
    private readonly listingLinks: ListingReviewRepository = listingReviewRepository,
  ) {}

  // ---------------------------------------------------------------- admin

  async listAdmin(query: AdminProductQuery): Promise<{ items: AdminProductDto[]; meta: PaginationMeta }> {
    const q = query.q?.trim();
    const barcode = q && looksLikeBarcode(q) ? normalizeBarcode(q) : null;
    const filter = {
      textPattern: q && !barcode?.ok ? containsPattern(q) : undefined,
      gtin: barcode?.ok ? barcode.gtin : undefined,
      categoryId: query.categoryId ? new Types.ObjectId(query.categoryId) : undefined,
      status: query.status,
      enabled: query.enabled,
      countryCode: query.country,
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([
      this.products.listAdmin(filter, query.sort, skip, limit),
      this.products.countAdmin(filter),
    ]);
    return { items: await this.toAdminDtos(records), meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async getAdmin(id: string): Promise<AdminProductDto> {
    const product = await this.findOrThrow(id);
    const [dto] = await this.toAdminDtos([product]);
    return dto!;
  }

  /**
   * Creates a product. When it looks like an existing product, nothing is saved and the API answers
   * 409 POSSIBLE_DUPLICATE listing the similar products; resending with their ids in
   * `distinctFrom` records that a person confirmed they are different.
   */
  async create(input: ProductInput, actor: ActorContext, distinctFrom: string[] = []): Promise<AdminProductDto> {
    const prepared = await this.prepare(input, null);
    const duplicates = await this.matcher.findDuplicates(this.subjectOf(prepared, null), []);
    const confirmed = new Set(distinctFrom);
    const unconfirmed = duplicates.filter((match) => !confirmed.has(match.product._id.toString()));
    if (unconfirmed.length > 0) {
      throw new AppError(
        409,
        ErrorCodes.POSSIBLE_DUPLICATE,
        unconfirmed.length === 1
          ? 'This product looks like one that is already in the catalogue.'
          : `This product looks like ${unconfirmed.length} products already in the catalogue.`,
        { context: { candidates: unconfirmed.map(toMatchCandidateDto) } },
      );
    }

    const slug = input.slug ?? (await this.freeSlug(productSlugBase(prepared.brand, prepared.name, prepared.size?.display ?? null)));
    let created: ProductRecord;
    try {
      created = await this.products.create({
        ...prepared,
        slug,
        image: null,
        enabled: input.enabled,
        archivedAt: null,
        mergedIntoId: null,
        mergedAt: null,
        createdBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
        updatedBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
      });
    } catch (error) {
      throw this.mapDuplicateKey(error, slug);
    }

    const now = this.clock();
    for (const match of duplicates) {
      // The person creating the product looked at these and confirmed they are different.
      await this.reviews.recordDecision({
        productId: created._id,
        candidateId: match.product._id,
        verdict: match.comparison.verdict === 'exact' ? 'exact' : 'probable',
        score: match.comparison.score,
        reasons: match.comparison.reasons,
        differences: match.comparison.differences,
        source: 'product_created',
        status: 'distinct',
        resolvedBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
        resolvedAt: now,
        resolutionNote: 'Confirmed as a different product when this product was created',
      });
    }

    this.matcher.invalidateBrandCache();
    await this.audit.record(actor, {
      action: 'product.created',
      entityType: 'product',
      entityId: created._id,
      next: productAuditSnapshot(created),
    });
    return this.getAdmin(created._id.toString());
  }

  /**
   * Updates a product. When the change makes it look like another product, a review is raised for
   * the pair (the update itself is saved). Returns how many reviews were raised.
   */
  async update(id: string, patch: ProductPatch, actor: ActorContext): Promise<{ product: AdminProductDto; reviewsRaised: number }> {
    const existing = await this.findOrThrow(id);
    if (existing.mergedIntoId) throw AppError.conflict('This product was merged into another product and can no longer be edited.');
    if (patch.enabled && existing.archivedAt) throw AppError.conflict('Archived products cannot be enabled. Restore the product first.');

    const soldBy = patch.soldBy ?? existing.soldBy;
    const merged: ProductInput = {
      name: patch.name ?? existing.name,
      brand: patch.brand !== undefined ? patch.brand : existing.brand,
      description: patch.description !== undefined ? patch.description : existing.description,
      categoryId: patch.categoryId ?? (existing.subcategoryId ?? existing.categoryId).toString(),
      soldBy,
      // Switching to "by weight"/"each" drops the package size unless one is sent explicitly.
      size: patch.size !== undefined ? patch.size : soldBy === 'package' ? (existing.size?.display ?? null) : null,
      barcodes: patch.barcodes ?? existing.barcodes.map((barcode) => barcode.code),
      countryCodes: patch.countryCodes ?? existing.countryCodes,
      attributes: patch.attributes ?? existing.attributes ?? {},
      enabled: patch.enabled ?? existing.enabled,
    };
    const prepared = await this.prepare(merged, existing);

    const set: Partial<ProductAttrs> = { ...prepared, enabled: merged.enabled };
    if (patch.slug !== undefined) set.slug = patch.slug;
    if (actor.userId) set.updatedBy = new Types.ObjectId(actor.userId);

    let updated: ProductRecord | null;
    try {
      updated = await this.products.updateById(existing._id, set);
    } catch (error) {
      throw this.mapDuplicateKey(error, set.slug ?? existing.slug);
    }
    if (!updated) throw AppError.notFound('Product not found');
    this.matcher.invalidateBrandCache();
    await this.dealSync.productChanged(updated);

    await this.audit.record(actor, {
      action: 'product.updated',
      entityType: 'product',
      entityId: existing._id,
      previous: productAuditSnapshot(existing),
      next: productAuditSnapshot(updated),
    });

    const identityChanged =
      JSON.stringify(productSubject(existing)) !== JSON.stringify(productSubject(updated)) || existing.archivedAt !== updated.archivedAt;
    const reviewsRaised = identityChanged && !updated.archivedAt ? await this.raiseDuplicateReviews(updated, 'product_updated') : 0;
    return { product: await this.getAdmin(id), reviewsRaised };
  }

  /** Retires a product: hidden from the website; open reviews involving it are closed. */
  async archive(id: string, actor: ActorContext): Promise<AdminProductDto> {
    const existing = await this.findOrThrow(id);
    if (existing.mergedIntoId) throw AppError.conflict('This product was merged into another product.');
    if (existing.archivedAt) return this.getAdmin(id);
    const updated = await this.products.updateById(existing._id, {
      archivedAt: this.clock(),
      enabled: false,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) throw AppError.notFound('Product not found');
    await this.dealSync.productChanged(updated);
    await this.reviews.markObsoleteForProduct(existing._id, this.clock());
    await this.audit.record(actor, {
      action: 'product.archived',
      entityType: 'product',
      entityId: existing._id,
      previous: productAuditSnapshot(existing),
      next: productAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  /** Brings an archived product back, still disabled until an admin enables it. */
  async restore(id: string, actor: ActorContext): Promise<AdminProductDto> {
    const existing = await this.findOrThrow(id);
    if (existing.mergedIntoId) throw AppError.conflict('Merged products cannot be restored.');
    if (!existing.archivedAt) return this.getAdmin(id);
    const updated = await this.products.updateById(existing._id, {
      archivedAt: null,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) throw AppError.notFound('Product not found');
    await this.dealSync.productChanged(updated);
    await this.audit.record(actor, {
      action: 'product.restored',
      entityType: 'product',
      entityId: existing._id,
      previous: productAuditSnapshot(existing),
      next: productAuditSnapshot(updated),
    });
    await this.raiseDuplicateReviews(updated, 'product_updated');
    return this.getAdmin(id);
  }

  /** Permanent deletion (e.g. created by mistake). Not possible once other products were merged into it. */
  async delete(id: string, actor: ActorContext): Promise<void> {
    const existing = await this.findOrThrow(id);
    const deals = await this.dealRecords.countByProduct(existing._id);
    if (deals > 0) {
      throw AppError.conflict(`${deals} deal${deals === 1 ? ' refers' : 's refer'} to this product and ${deals === 1 ? 'is' : 'are'} kept for price history. Archive the product instead.`);
    }
    const mergedFrom = await this.products.countMergedInto(existing._id);
    if (mergedFrom > 0) {
      throw AppError.conflict(
        `${mergedFrom} merged product${mergedFrom === 1 ? '' : 's'} point${mergedFrom === 1 ? 's' : ''} to this product, so its links must keep working. Archive it instead.`,
      );
    }
    await this.products.deleteById(existing._id);
    this.matcher.invalidateBrandCache();
    await this.reviews.markObsoleteForProduct(existing._id, this.clock());
    await deleteCatalogueImage(existing.image, 'product deleted');
    await this.audit.record(actor, {
      action: 'product.deleted',
      entityType: 'product',
      entityId: existing._id,
      previous: productAuditSnapshot(existing),
    });
  }

  async uploadImage(id: string, upload: CatalogueImageUpload, actor: ActorContext): Promise<AdminProductDto> {
    const existing = await this.findOrThrow(id);
    if (existing.mergedIntoId) throw AppError.conflict('This product was merged into another product.');
    const image = await storeCatalogueImage('product-images', upload, actor.userId, this.clock());
    const updated = await this.products.updateById(existing._id, {
      image,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) {
      await deleteCatalogueImage(image, 'product vanished during upload');
      throw AppError.notFound('Product not found');
    }
    await deleteCatalogueImage(existing.image, 'product image replaced');
    await this.audit.record(actor, {
      action: 'product.image_uploaded',
      entityType: 'product',
      entityId: existing._id,
      previous: { name: productDisplayName(existing), image: imageAuditSnapshot(existing.image) },
      next: { name: productDisplayName(existing), image: imageAuditSnapshot(image) },
    });
    return this.getAdmin(id);
  }

  async removeImage(id: string, actor: ActorContext): Promise<AdminProductDto> {
    const existing = await this.findOrThrow(id);
    if (!existing.image) return this.getAdmin(id);
    await this.products.updateById(existing._id, {
      image: null,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    await deleteCatalogueImage(existing.image, 'product image removed');
    await this.audit.record(actor, {
      action: 'product.image_removed',
      entityType: 'product',
      entityId: existing._id,
      previous: { name: productDisplayName(existing), image: imageAuditSnapshot(existing.image) },
      next: { name: productDisplayName(existing), image: null },
    });
    return this.getAdmin(id);
  }

  /**
   * Merges a confirmed duplicate (`sourceId`) into the product that is kept (`targetId`, spec 21.6).
   * The kept product receives the duplicate's barcodes and countries, and its image and description
   * when it has none. The duplicate is retired; its page redirects to the kept product.
   *
   * Not transactional (local MongoDB is a standalone server): the duplicate is released first so
   * its barcodes can move, and restored if updating the kept product fails.
   */
  async merge(sourceId: string, targetId: string, actor: ActorContext): Promise<AdminProductDto> {
    if (sourceId === targetId) throw AppError.invalidField('body.targetId', 'Choose a different product to keep');
    const source = await this.findOrThrow(sourceId);
    const target = await this.products.findById(targetId);
    if (!target) throw AppError.invalidField('body.targetId', 'The product to keep was not found');
    if (source.mergedIntoId) throw AppError.conflict(`"${productDisplayName(source)}" was already merged into another product.`);
    if (target.mergedIntoId) throw AppError.conflict(`"${productDisplayName(target)}" was merged into another product; merge into that one instead.`);
    if (target.archivedAt) throw AppError.conflict(`"${productDisplayName(target)}" is archived. Restore it before merging products into it.`);

    const now = this.clock();
    const targetGtins = new Set(target.barcodes.map((barcode) => barcode.gtin));
    const receivedBarcodes = source.barcodes.filter((barcode) => !targetGtins.has(barcode.gtin));
    const receivedCountries = source.countryCodes.filter((code) => !target.countryCodes.includes(code));
    const moveImage = !target.image && !!source.image;
    const receivedAttributes = Object.fromEntries(Object.entries(source.attributes ?? {}).filter(([key]) => !(key in (target.attributes ?? {}))));
    const userId = actor.userId ? new Types.ObjectId(actor.userId) : null;

    const retired = await this.products.updateById(source._id, {
      barcodes: [],
      enabled: false,
      archivedAt: source.archivedAt ?? now,
      mergedIntoId: target._id,
      mergedAt: now,
      image: moveImage ? null : source.image,
      ...(userId ? { updatedBy: userId } : {}),
    });
    if (!retired) throw AppError.notFound('Product not found');

    let kept: ProductRecord | null;
    try {
      kept = await this.products.updateById(target._id, {
        barcodes: [...target.barcodes, ...receivedBarcodes],
        countryCodes: [...target.countryCodes, ...receivedCountries],
        image: moveImage ? source.image : target.image,
        description: target.description ?? source.description,
        attributes: { ...receivedAttributes, ...(target.attributes ?? {}) },
        ...(userId ? { updatedBy: userId } : {}),
      });
      if (!kept) throw AppError.notFound('The product to keep was not found');
    } catch (error) {
      await this.products.updateById(source._id, {
        barcodes: source.barcodes,
        enabled: source.enabled,
        archivedAt: source.archivedAt,
        mergedIntoId: null,
        mergedAt: null,
        image: source.image,
      });
      throw error;
    }

    this.matcher.invalidateBrandCache();
    if (!moveImage && source.image) await deleteCatalogueImage(source.image, 'merged product image');
    await this.products.repointMerged(source._id, target._id);
    await this.dealSync.productMerged(source._id, kept!);
    // Collected listings linked to the duplicate now point to the product kept.
    await this.listingLinks.repointLinks(source._id, target._id);
    // Shoppers' favourites, price tracking and list items follow the product kept.
    await repointShopperData(source._id, target._id);
    await this.reviews.markObsoleteForProduct(source._id, now);

    await this.audit.record(actor, {
      action: 'product.merged',
      entityType: 'product',
      entityId: source._id,
      previous: productAuditSnapshot(source),
      next: productAuditSnapshot(retired),
    });
    await this.audit.record(actor, {
      action: 'product.merge_received',
      entityType: 'product',
      entityId: target._id,
      previous: { name: productDisplayName(target) },
      next: {
        name: productDisplayName(kept),
        mergedProductId: source._id.toString(),
        mergedProductName: productDisplayName(source),
        barcodesAdded: receivedBarcodes.map((barcode) => barcode.code),
        countriesAdded: receivedCountries,
        imageMoved: moveImage,
      },
    });
    return this.getAdmin(target._id.toString());
  }

  /** Brand spellings in use, for suggestions in the product form. */
  async listBrands(q: string | undefined): Promise<{ brand: string; productCount: number }[]> {
    const prefix = q ? new RegExp(`^${escapeRegExp(foldText(q))}`) : undefined;
    return this.products.distinctBrands(prefix, q ? 20 : 300);
  }

  async summary(): Promise<{ total: number; enabled: number; archived: number; merged: number }> {
    return this.products.countSummary();
  }

  /** What the matcher makes of a listing, without saving anything. */
  async matchPreview(input: Parameters<MatchService['preview']>[0]): Promise<MatchPreviewDto> {
    const preview = await this.matcher.preview(input);
    return { ...preview, matches: preview.matches.map(toMatchCandidateDto) };
  }

  /** Raises a review for every product the given one probably duplicates. Returns how many are new. */
  async raiseDuplicateReviews(product: ProductRecord, source: MatchReviewSource): Promise<number> {
    if (product.mergedIntoId || product.archivedAt) return 0;
    const duplicates = await this.matcher.findDuplicates(productSubject(product), [product._id]);
    let raised = 0;
    for (const match of duplicates) {
      const outcome = await this.reviews.raise({
        productId: product._id,
        candidateId: match.product._id,
        verdict: match.comparison.verdict === 'exact' ? 'exact' : 'probable',
        score: match.comparison.score,
        reasons: match.comparison.reasons,
        differences: match.comparison.differences,
        source,
      });
      if (outcome !== 'exists') raised += 1;
    }
    return raised;
  }

  /** Recomputes a stored identity built by an older version of the normalisation rules. */
  async refreshIdentity(product: ProductRecord): Promise<ProductRecord> {
    const identity = computeIdentity(product.name, product.brand);
    if (JSON.stringify(identity) === JSON.stringify(product.identity)) return product;
    const updated = await this.products.updateById(product._id, {
      identity,
      searchTokens: searchTokens(product.brand, product.name, product.size?.display),
    });
    return updated ?? product;
  }

  // ---------------------------------------------------------------- public

  async listPublic(location: LocationContext, query: PublicProductQuery): Promise<{ items: ProductSummaryDto[]; meta: PaginationMeta }> {
    const visible = await this.categories.visibleCategories(location.country.code);
    let categoryId: Types.ObjectId | undefined;
    let subcategoryId: Types.ObjectId | undefined;
    if (query.category) {
      const category = [...visible.byId.values()].find((candidate) => candidate.slug === query.category);
      const isVisible = category && [...visible.topLevelIds, ...visible.subcategoryIds].some((id) => id.equals(category._id));
      if (!category || !isVisible) throw AppError.notFound('Category not found');
      if (category.parentId) subcategoryId = category._id;
      else categoryId = category._id;
    }

    const q = query.q?.trim();
    const barcode = q && looksLikeBarcode(q) ? normalizeBarcode(q) : null;
    const words = q && !barcode?.ok ? tokenize(foldText(q)).slice(0, 6) : [];
    const filter = {
      countryCode: location.country.code,
      visibleCategoryIds: visible.topLevelIds,
      visibleSubcategoryIds: visible.subcategoryIds,
      categoryId,
      subcategoryId,
      gtin: barcode?.ok ? barcode.gtin : undefined,
      searchPatterns: words.map((word) => new RegExp(`^${escapeRegExp(word)}`)),
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([
      this.products.listPublic(filter, query.sort === 'newest' ? 'created_desc' : 'name_asc', skip, limit),
      this.products.countPublic(filter),
    ]);
    const summaries = this.categorySummaries(visible.byId, location);
    const items = records.map((product) => {
      const { category, subcategory } = this.categoryRefs(product, summaries);
      return toProductSummaryDto(product, category, subcategory, location);
    });
    return { items, meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  /**
   * A product page. A merged product resolves to the product it was merged into (the returned slug
   * then differs from the requested one, so the website can redirect).
   */
  async getPublic(location: LocationContext, slug: string): Promise<ProductDto> {
    let product = await this.products.findBySlug(slug);
    for (let hops = 0; product?.mergedIntoId && hops < MAX_MERGE_HOPS; hops += 1) {
      product = await this.products.findById(product.mergedIntoId);
    }
    if (!product || product.mergedIntoId || product.archivedAt || !product.enabled || !product.countryCodes.includes(location.country.code)) {
      throw AppError.notFound('Product not found');
    }
    const visible = await this.categories.visibleCategories(location.country.code);
    const visibleIds = new Set([...visible.topLevelIds, ...visible.subcategoryIds].map(String));
    if (!visibleIds.has(product.categoryId.toString()) || (product.subcategoryId && !visibleIds.has(product.subcategoryId.toString()))) {
      throw AppError.notFound('Product not found');
    }
    const { category, subcategory } = this.categoryRefs(product, this.categorySummaries(visible.byId, location));
    return toProductDto(product, category, subcategory, location);
  }

  /**
   * Summaries of the given products that are public in this location (shopper features: favourites,
   * lists, tracking, comparison). Hidden, archived, merged or foreign products are left out.
   */
  async publicSummaries(location: LocationContext, productIds: readonly Types.ObjectId[]): Promise<Map<string, { summary: ProductSummaryDto; record: ProductRecord }>> {
    const result = new Map<string, { summary: ProductSummaryDto; record: ProductRecord }>();
    if (productIds.length === 0) return result;
    const [records, visible] = await Promise.all([this.products.findByIds([...productIds]), this.categories.visibleCategories(location.country.code)]);
    const visibleIds = new Set([...visible.topLevelIds, ...visible.subcategoryIds].map(String));
    const summaries = this.categorySummaries(visible.byId, location);
    for (const product of records) {
      if (product.mergedIntoId || product.archivedAt || !product.enabled || !product.countryCodes.includes(location.country.code)) continue;
      if (!visibleIds.has(product.categoryId.toString()) || (product.subcategoryId && !visibleIds.has(product.subcategoryId.toString()))) continue;
      const { category, subcategory } = this.categoryRefs(product, summaries);
      result.set(product._id.toString(), { summary: toProductSummaryDto(product, category, subcategory, location), record: product });
    }
    return result;
  }

  // ---------------------------------------------------------------- helpers

  private categorySummaries(byId: Map<string, CategoryRecord>, location: LocationContext): Map<string, CategorySummaryDto> {
    return new Map([...byId.entries()].map(([id, category]) => [id, toCategorySummaryDto(category, location)]));
  }

  private categoryRefs(product: ProductRecord, summaries: Map<string, CategorySummaryDto>) {
    const category = summaries.get(product.categoryId.toString());
    if (!category) throw AppError.internal(new Error(`Category ${product.categoryId.toString()} missing for a visible product`));
    const subcategory = product.subcategoryId ? (summaries.get(product.subcategoryId.toString()) ?? null) : null;
    return { category, subcategory };
  }

  private async findOrThrow(id: string): Promise<ProductRecord> {
    const product = await this.products.findById(id);
    if (!product) throw AppError.notFound('Product not found');
    return product;
  }

  /** Validates and normalises everything except the slug (shared by create and update). */
  private async prepare(input: ProductInput, existing: ProductRecord | null): Promise<PreparedProduct> {
    const assignment = await this.categories.resolveAssignment(input.categoryId);

    // Countries
    const countryCodes = [...new Set(input.countryCodes.map((code) => code.toUpperCase()))];
    const known = new Set((await this.countries.findAll()).map((country) => country.code));
    const unknown = countryCodes.find((code) => !known.has(code));
    if (unknown) throw AppError.invalidField('body.countryCodes', `Unknown country "${unknown}"`);
    if (assignment.countryCode && countryCodes.some((code) => code !== assignment.countryCode)) {
      const name = (assignment.subcategory ?? assignment.category).name;
      throw AppError.invalidField('body.countryCodes', `The category "${name}" exists only in ${assignment.countryCode}`);
    }

    // Size
    let size: ProductSize | null = null;
    if (input.soldBy === 'package') {
      if (!input.size) throw AppError.invalidField('body.size', 'Enter the package size, e.g. "2 L" or "6 x 355 mL"');
      const parsed = parseSize(input.size);
      if (!parsed.ok) throw AppError.invalidField('body.size', parsed.message);
      size = {
        packCount: parsed.packCount,
        quantity: parsed.quantity,
        unit: parsed.unit,
        netValue: parsed.netValue,
        netUnit: parsed.netUnit,
        display: parsed.display,
      };
    } else if (input.size) {
      throw AppError.invalidField('body.size', 'Products sold by weight or by the piece have no package size. Clear this field.');
    }

    // Barcodes: valid, unique within the product, not used by another product.
    const barcodes: (ProductBarcode & { index: number })[] = [];
    const errors: { path: string; message: string }[] = [];
    input.barcodes.forEach((raw, index) => {
      if (raw.trim() === '') return;
      const result = normalizeBarcode(raw);
      if (!result.ok) errors.push({ path: `body.barcodes.${index}`, message: `${raw.trim()}: ${result.message}` });
      else if (!barcodes.some((barcode) => barcode.gtin === result.gtin)) {
        barcodes.push({ code: result.code, format: result.format, gtin: result.gtin, index });
      }
    });
    if (errors.length > 0) throw AppError.validation(errors, errors[0]!.message);
    const owners = (await this.products.findByGtins(barcodes.map((barcode) => barcode.gtin))).filter(
      (owner) => !existing || !owner._id.equals(existing._id),
    );
    for (const barcode of barcodes) {
      const owner = owners.find((candidate) => candidate.barcodes.some((other) => other.gtin === barcode.gtin));
      if (!owner) continue;
      throw AppError.invalidField(
        `body.barcodes.${barcode.index}`,
        `${barcode.code} already belongs to "${productDisplayName(owner)}"${owner.archivedAt ? ' (archived)' : ''}. A barcode identifies one product: merge the two if they are the same.`,
      );
    }

    const brand = input.brand?.trim() || null;
    return {
      name: input.name,
      brand,
      description: input.description ?? null,
      categoryId: assignment.category._id,
      subcategoryId: assignment.subcategory?._id ?? null,
      soldBy: input.soldBy,
      size,
      barcodes: barcodes.map(({ index: _index, ...barcode }) => barcode),
      attributes: input.attributes,
      countryCodes,
      identity: computeIdentity(input.name, brand),
      searchTokens: searchTokens(brand, input.name, size?.display),
    };
  }

  private subjectOf(prepared: PreparedProduct, id: string | null): MatchSubject {
    return {
      id,
      displayName: productDisplayName(prepared),
      brand: prepared.brand,
      identity: prepared.identity,
      size: prepared.size ? { netValue: prepared.size.netValue, netUnit: prepared.size.netUnit, display: prepared.size.display } : null,
      soldBy: prepared.soldBy,
      gtins: prepared.barcodes.map((barcode) => barcode.gtin),
      categoryId: prepared.categoryId.toString(),
      attributes: prepared.attributes,
    };
  }

  /** "milk-2-l", or "milk-2-l-2", "milk-2-l-3"... when taken. */
  private async freeSlug(base: string): Promise<string> {
    const root = base || 'product';
    for (let suffix = 1; suffix <= MAX_SLUG_SUFFIX; suffix += 1) {
      const candidate = suffix === 1 ? root : `${root.slice(0, 115)}-${suffix}`;
      if (!(await this.products.slugExists(candidate))) return candidate;
    }
    throw AppError.invalidField('body.slug', 'Choose a URL name for this product');
  }

  private mapDuplicateKey(error: unknown, slug: string): unknown {
    if (!isDuplicateKeyError(error)) return error;
    const pattern = duplicateKeyPattern(error);
    if ('barcodes.gtin' in pattern) return AppError.invalidField('body.barcodes', 'One of these barcodes was just added to another product');
    return AppError.invalidField('body.slug', `Another product already uses the URL name "${slug}"`);
  }

  private async toAdminDtos(records: ProductRecord[]): Promise<AdminProductDto[]> {
    const ids = records.map((record) => record._id);
    const categoryIds = [
      ...new Map(
        records.flatMap((record) => [record.categoryId, record.subcategoryId]).filter((id): id is Types.ObjectId => !!id).map((id) => [id.toString(), id]),
      ).values(),
    ];
    const mergedIntoIds = records.map((record) => record.mergedIntoId).filter((id): id is Types.ObjectId => !!id);
    const [categories, mergedInto, mergedFromCounts, pendingReviewCounts, tree] = await Promise.all([
      this.categoryRecords.findByIds(categoryIds),
      this.products.findByIds(mergedIntoIds),
      this.products.countMergedIntoByIds(ids),
      this.reviews.countPendingByProduct(ids),
      this.locations.getTree().catch((err: unknown) => {
        logger.warn({ err }, 'Could not load launched cities for product links');
        return [];
      }),
    ]);
    const launchedCityPaths = new Map<string, string>();
    for (const country of tree) {
      const region = country.regions.find((candidate) => candidate.cities.length > 0);
      const city = region?.cities[0];
      if (region && city) launchedCityPaths.set(country.code, `/${country.slug}/${region.slug}/${city.slug}`);
    }
    const context: AdminProductContext = {
      categories: new Map(categories.map((category) => [category._id.toString(), category])),
      mergedInto: new Map(mergedInto.map((product) => [product._id.toString(), product])),
      mergedFromCounts,
      pendingReviewCounts,
      launchedCityPaths,
    };
    return records.map((record) => toAdminProductDto(record, context));
  }
}

export const productService = new ProductService();
