import { Types } from 'mongoose';
import { env } from '../../config/env';
import { AppError, ErrorCodes } from '../../utils/app-error';
import { type CurrencyCode, fromMinorUnits, MoneyError, toMinorUnits } from '../../utils/money';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import { containsPattern, escapeRegExp } from '../../utils/regex';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import type { AuditAction } from '../audit/audit-log.model';
import { foldText, tokenize } from '../catalogue/normalization/text';
import { type CategorySummaryDto, toCategorySummaryDto } from '../categories/category.dto';
import { type CategoryService, categoryService, type VisibleCategories } from '../categories/category.service';
import { type CityRepository, cityRepository } from '../cities/city.repository';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import { type LocationService, locationService } from '../locations/location.service';
import type { LocationContext } from '../locations/location.types';
import { productDisplayName, toProductSummaryDto } from '../products/product.dto';
import type { ProductRecord } from '../products/product.model';
import { type ProductRepository, productRepository } from '../products/product.repository';
import { type ProductService, productService } from '../products/product.service';
import { type RegionRepository, regionRepository } from '../regions/region.repository';
import type { RetailerRecord } from '../retailers/retailer.model';
import { type RetailerRepository, retailerRepository } from '../retailers/retailer.repository';
import { type SourceRepository, sourceRepository } from '../sources/source.repository';
import type { StoreRecord } from '../stores/store.model';
import { type StoreRepository, storeRepository } from '../stores/store.repository';
import { type UserRepository, userRepository } from '../users/user.repository';
import { dedupeKeyOf, productFacets } from './deal-catalogue';
import { resolveOfferArea } from './offer-area';
import {
  canApply,
  comparablePriceMinor,
  computePrices,
  type DealAction,
  DEAL_ACTIONS,
  type DealScope,
  type DealStatus,
  isRunning,
  LARGE_DISCOUNT_PERCENT,
  type PriceUnit,
  type PromotionType,
  resolveValidity,
  statusAfter,
  unitPrice,
} from './deal-rules';
import { type AdminDealDto, dealAuditSnapshot, type DealDto, toDealDto } from './deal.dto';
import type { DealAttrs, DealRecord, DealStatusChange } from './deal.model';
import { type DealPublicFilter, type DealRepository, dealRepository, type DealSort } from './deal.repository';
import type { FlyerRecord } from '../flyers/flyer.model';
import { type FlyerRepository, flyerRepository } from '../flyers/flyer.repository';
import type { DealCollection } from './deal.validation';

export interface DealInput {
  productId: string;
  retailerId: string;
  scope: DealScope;
  storeId?: string | null | undefined;
  cityId?: string | null | undefined;
  regionId?: string | null | undefined;
  promotionType: PromotionType;
  priceUnit?: PriceUnit | undefined;
  regularPrice?: string | null | undefined;
  salePrice: string;
  multiBuyQuantity?: number | null | undefined;
  title?: string | null | undefined;
  description?: string | null | undefined;
  conditions?: string | null | undefined;
  startDate?: string | null | undefined;
  expiryDate?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  sourceNote?: string | null | undefined;
  /** The weekly flyer the offer comes from (same retailer); its link becomes the default source. */
  flyerId?: string | null | undefined;
  flyerPage?: number | null | undefined;
}

export type DealPatch = Partial<DealInput>;

export interface SaveOptions {
  /** Publish now: the person saving confirms the price against the source (needs review rights). */
  publish?: boolean | undefined;
  confirmLargeDiscount?: boolean | undefined;
  canReview: boolean;
}

/** A collected offer's origin (Phase 5 ingestion). */
export interface CollectedContext {
  sourceId: Types.ObjectId;
  sourceName: string;
  syncRunId: Types.ObjectId;
  externalId: string;
  /** When the collector read the offer. */
  observedAt: Date;
  /** Go live without a person's review (the source allows it and the product match is certain). */
  publish: boolean;
}

export interface CollectedOutcome {
  outcome: 'created' | 'reverified' | 'unchanged';
  dealId: string;
  status: DealStatus;
  /** Earlier deals for the same offer replaced by this price. */
  superseded: number;
}

export interface AdminDealQuery {
  status: DealStatus | 'all';
  retailerId?: string | undefined;
  cityId?: string | undefined;
  productId?: string | undefined;
  flyerId?: string | undefined;
  q?: string | undefined;
  page: number;
  pageSize: number;
}

export interface PublicDealQuery {
  category?: string | undefined;
  retailer?: string | undefined;
  store?: string | undefined;
  brand?: string | undefined;
  minDiscount?: number | undefined;
  maxPrice?: string | undefined;
  expiresWithin?: '1' | '3' | '7' | undefined;
  dealType?: PromotionType | undefined;
  timing: 'current' | 'upcoming';
  /** Offers from one flyer (its slug). */
  flyer?: string | undefined;
  q?: string | undefined;
  sort: Exclude<DealSort, 'savings_desc'>;
  page: number;
  pageSize: number;
}

export interface DealFacetsDto {
  retailers: { slug: string; name: string; count: number }[];
  categories: { slug: string; name: string; count: number; subcategories: { slug: string; name: string; count: number }[] }[];
  brands: { key: string; brand: string; count: number }[];
  stores: { slug: string; name: string; retailerName: string }[];
}

export interface ProductOffersDto {
  currencyCode: CurrencyCode;
  /** Current offers for everyone, cheapest first. */
  offers: DealDto[];
  /** Member-only prices, listed separately and never counted as the lowest price. */
  memberOffers: DealDto[];
  lowest: { dealId: string; comparablePriceMinor: number } | null;
  highest: { dealId: string; comparablePriceMinor: number } | null;
  /** Difference between the highest and lowest comparable prices (two or more offers). */
  spreadMinor: number | null;
  /** "item" or "kg": what the comparable prices are for. */
  comparedPer: 'item' | 'kg';
}

export interface PriceHistoryDto {
  currencyCode: CurrencyCode;
  comparedPer: 'item' | 'kg';
  series: {
    retailer: { id: string; name: string };
    store: { id: string; name: string } | null;
    scope: DealScope;
    /** Prices per `comparedPer` (per-lb offers converted to per kg). */
    points: {
      observedAt: string;
      comparablePriceMinor: number;
      regularPriceMinor: number | null;
      promotionType: PromotionType;
      validFrom: string | null;
      validUntil: string | null;
    }[];
  }[];
  coverage: { observations: number; from: string | null; to: string | null; distinctDays: number; retailers: number; sufficient: boolean };
}

const ACTION_AUDIT: Record<DealAction, AuditAction> = {
  approve: 'deal.approved',
  reject: 'deal.rejected',
  verify: 'deal.verified',
  mark_unverified: 'deal.marked_unverified',
  expire: 'deal.expired',
};

const STATUS_LABELS: Record<DealStatus, string> = {
  pending_review: 'pending review',
  active: 'active',
  expired: 'expired',
  stale: 'stale (not re-verified in time)',
  unverified: 'unverified',
  rejected: 'rejected',
};

const COLLECTION_LIMIT = 8;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
}

function toObjectId(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

interface PreparedDeal {
  fields: Omit<
    DealAttrs,
    'status' | 'statusHistory' | 'lastVerifiedAt' | 'verifiedBy' | 'publishedAt' | 'rejectionReason' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'
  >;
  product: ProductRecord;
}

function flyerRef(flyer: FlyerRecord | undefined, page: number | null): AdminDealDto['source']['flyer'] {
  return flyer ? { id: flyer._id.toString(), title: flyer.title, startDate: flyer.startDate, expiryDate: flyer.expiryDate, page } : null;
}

export class DealService {
  constructor(
    private readonly deals: DealRepository = dealRepository,
    private readonly products: ProductRepository = productRepository,
    private readonly catalogue: ProductService = productService,
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly stores: StoreRepository = storeRepository,
    private readonly cities: CityRepository = cityRepository,
    private readonly regions: RegionRepository = regionRepository,
    private readonly countries: CountryRepository = countryRepository,
    private readonly categories: CategoryService = categoryService,
    private readonly locations: LocationService = locationService,
    private readonly users: UserRepository = userRepository,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
    private readonly sources: SourceRepository = sourceRepository,
    private readonly flyers: FlyerRepository = flyerRepository,
  ) {}

  // ================================================================ admin

  async listAdmin(query: AdminDealQuery): Promise<{ items: AdminDealDto[]; meta: PaginationMeta; counts: Record<DealStatus, number> }> {
    const filter = {
      status: query.status === 'all' ? undefined : query.status,
      retailerId: query.retailerId ? toObjectId(query.retailerId) : undefined,
      cityId: query.cityId ? toObjectId(query.cityId) : undefined,
      productId: query.productId ? toObjectId(query.productId) : undefined,
      flyerId: query.flyerId ? toObjectId(query.flyerId) : undefined,
      textPattern: query.q ? containsPattern(query.q) : undefined,
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total, counts] = await Promise.all([
      this.deals.listAdmin(filter, skip, limit),
      this.deals.countAdmin(filter),
      this.deals.countByStatus(),
    ]);
    return { items: await this.toAdminDtos(records), meta: buildPaginationMeta(query.page, query.pageSize, total), counts };
  }

  async getAdmin(id: string): Promise<AdminDealDto> {
    const [dto] = await this.toAdminDtos([await this.findOrThrow(id)]);
    return dto!;
  }

  async summary(): Promise<Record<DealStatus, number>> {
    return this.deals.countByStatus();
  }

  /** Manual entry (spec 21.7). Saved for review, or published at once by someone who may review. */
  async create(input: DealInput, options: SaveOptions, actor: ActorContext): Promise<AdminDealDto> {
    if (options.publish && !options.canReview) throw AppError.forbidden('Publishing needs the deal review permission. Save the deal for review instead.');
    const now = this.clock();
    const prepared = await this.prepare(input, null, options, now);
    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const publish = !!options.publish;

    let created: DealRecord;
    try {
      created = await this.deals.create({
        ...prepared.fields,
        status: publish ? 'active' : 'pending_review',
        statusHistory: [{ status: publish ? 'active' : 'pending_review', at: now, by: userId, note: publish ? 'Entered and verified' : 'Entered for review' }],
        lastVerifiedAt: publish ? now : null,
        verifiedBy: publish ? userId : null,
        publishedAt: publish ? now : null,
        rejectionReason: null,
        createdBy: userId,
        updatedBy: userId,
      });
    } catch (error) {
      throw this.mapDuplicate(error);
    }
    if (publish) await this.recordObservation(created, now, userId);
    await this.audit.record(actor, {
      action: 'deal.created',
      entityType: 'deal',
      entityId: created._id,
      next: dealAuditSnapshot(created, productDisplayName(prepared.product)),
    });
    return this.getAdmin(created._id.toString());
  }

  /**
   * Edits a deal. A published, expired or rejected deal goes back to review after a change, unless
   * the person editing may review and confirms the price again (publish).
   */
  async update(id: string, patch: DealPatch, options: SaveOptions, actor: ActorContext): Promise<AdminDealDto> {
    if (options.publish && !options.canReview) throw AppError.forbidden('Publishing needs the deal review permission. Save the deal for review instead.');
    const existing = await this.findOrThrow(id);
    const now = this.clock();
    const merged: DealInput = { ...this.toInput(existing), ...this.definedOnly(patch) };
    const prepared = await this.prepare(merged, existing, options, now);
    const userId = actor.userId ? toObjectId(actor.userId) : null;

    const changed = JSON.stringify(dealAuditSnapshot({ ...existing, ...prepared.fields }, '')) !== JSON.stringify(dealAuditSnapshot(existing, ''));
    const publish = !!options.publish;
    if (!changed && !publish) return this.getAdmin(id);

    const nextStatus: DealStatus = publish ? 'active' : 'pending_review';
    const set: Partial<DealAttrs> = { ...prepared.fields, status: nextStatus, rejectionReason: null, updatedBy: userId };
    if (publish) {
      set.lastVerifiedAt = now;
      set.verifiedBy = userId;
      set.publishedAt = existing.publishedAt ?? now;
    }
    const history: DealStatusChange | undefined =
      nextStatus !== existing.status || publish
        ? { status: nextStatus, at: now, by: userId, note: publish ? 'Edited and verified' : 'Edited; waiting for review' }
        : undefined;

    let updated: DealRecord | null;
    try {
      updated = await this.deals.update(existing._id, set, history);
    } catch (error) {
      throw this.mapDuplicate(error);
    }
    if (!updated) throw AppError.notFound('Deal not found');
    if (publish) await this.recordObservation(updated, now, userId);
    await this.audit.record(actor, {
      action: 'deal.updated',
      entityType: 'deal',
      entityId: existing._id,
      previous: dealAuditSnapshot(existing, productDisplayName(prepared.product)),
      next: dealAuditSnapshot(updated, productDisplayName(prepared.product)),
    });
    return this.getAdmin(id);
  }

  /** Review actions (spec 21.7): approve, reject, verify prices, mark unverified, expire. */
  async act(id: string, action: DealAction, note: string | null, actor: ActorContext): Promise<AdminDealDto> {
    const existing = await this.findOrThrow(id);
    if (!canApply(action, existing.status)) {
      throw AppError.conflict(`A deal that is ${STATUS_LABELS[existing.status]} cannot be ${action === 'mark_unverified' ? 'marked unverified' : `${action}d`}.`);
    }
    if ((action === 'reject' || action === 'mark_unverified') && !note) {
      throw AppError.invalidField('body.note', action === 'reject' ? 'Give the reason for rejecting this deal' : 'Explain why the price can no longer be confirmed');
    }
    const now = this.clock();
    const publishes = action === 'approve' || action === 'verify';
    if (publishes && existing.expiresAt && existing.expiresAt <= now) {
      throw AppError.conflict('This offer has already ended, so it cannot be published. Update its dates or expire it.');
    }
    if (publishes) await this.assertPublishable(existing);

    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const set: Partial<DealAttrs> = { status: statusAfter(action), updatedBy: userId };
    if (publishes) {
      set.lastVerifiedAt = now;
      set.verifiedBy = userId;
      set.publishedAt = existing.publishedAt ?? now;
    }
    if (action === 'reject') {
      set.rejectionReason = note;
      set.dedupeKey = null; // the same offer may be entered again correctly
    }
    const updated = await this.deals.transition(existing._id, [existing.status], set, { status: statusAfter(action), at: now, by: userId, note });
    if (!updated) throw AppError.conflict('Someone changed this deal a moment ago. Reload and try again.');
    if (publishes) await this.recordObservation(updated, now, userId);

    const product = await this.products.findById(existing.productId);
    const name = product ? productDisplayName(product) : 'deleted product';
    await this.audit.record(actor, {
      action: ACTION_AUDIT[action],
      entityType: 'deal',
      entityId: existing._id,
      previous: { name, status: existing.status, lastVerifiedAt: existing.lastVerifiedAt?.toISOString() ?? null },
      next: { name, status: updated.status, lastVerifiedAt: updated.lastVerifiedAt?.toISOString() ?? null, note },
    });
    return this.getAdmin(id);
  }

  /** Deletes a deal entered by mistake. Published deals are kept for price history (spec 6.5). */
  async delete(id: string, actor: ActorContext): Promise<void> {
    const existing = await this.findOrThrow(id);
    if (existing.publishedAt || !['pending_review', 'rejected'].includes(existing.status)) {
      throw AppError.conflict('Published deals are kept for price history. Expire or reject this deal instead.');
    }
    await this.deals.deleteById(existing._id);
    const product = await this.products.findById(existing.productId);
    await this.audit.record(actor, {
      action: 'deal.deleted',
      entityType: 'deal',
      entityId: existing._id,
      previous: dealAuditSnapshot(existing, product ? productDisplayName(product) : 'deleted product'),
    });
  }

  // ================================================================ jobs

  /** Expires deals whose verified offer period has ended (deal-lifecycle queue). */
  async expireEnded(): Promise<number> {
    return this.deals.expireEnded(this.clock());
  }

  /**
   * Marks live deals not re-verified in time as stale (deal-lifecycle queue): entered deals after
   * DEAL_STALE_AFTER_DAYS, collected deals after their source's `staleAfterHours`.
   */
  async markStale(): Promise<number> {
    const now = this.clock();
    const defaultCutoff = new Date(now.getTime() - env.DEAL_STALE_AFTER_DAYS * 86_400_000);
    let total = await this.deals.markStale(defaultCutoff, now, { 'source.sourceId': null });
    const sources = await this.sources.findByIds(await this.deals.activeCollectedSourceIds());
    for (const source of sources) {
      const cutoff = new Date(now.getTime() - source.staleAfterHours * 3_600_000);
      total += await this.deals.markStale(cutoff, now, { 'source.sourceId': source._id }, `Not seen again at ${source.name} in time`);
    }
    return total;
  }

  // ================================================================ collected offers

  /**
   * A collected offer (Phase 5): validated with the same rules as entered deals. The same offer
   * seen again re-verifies the deal; a new price for the same offer id at the source replaces the
   * earlier deal. Offers go to review unless the source may publish without it; an unusually large
   * discount always goes to review.
   */
  async upsertCollected(input: DealInput, context: CollectedContext): Promise<CollectedOutcome> {
    const now = this.clock();
    // The same offer seen again is expected here: it re-verifies the deal instead of being refused.
    const prepared = await this.prepare(input, null, { confirmLargeDiscount: true, canReview: true }, now, false);
    const large = prepared.fields.discountPercentage !== null && prepared.fields.discountPercentage >= LARGE_DISCOUNT_PERCENT;
    const fields = {
      ...prepared.fields,
      source: {
        type: 'collected' as const,
        sourceId: context.sourceId,
        syncRunId: context.syncRunId,
        externalId: context.externalId,
        sourceUrl: prepared.fields.source.sourceUrl,
        note: null,
        flyerId: prepared.fields.source.flyerId,
        flyerPage: prepared.fields.source.flyerPage,
      },
    };
    const observedAt = context.observedAt > now ? now : context.observedAt;

    const existing = fields.dedupeKey ? await this.deals.findByDedupeKey(fields.dedupeKey) : null;
    if (existing) return this.seenAgain(existing, context.sourceName, observedAt, now);

    const superseded = await this.deals.supersedeCollected(context.sourceId, context.externalId, now, `Replaced by a newer offer from ${context.sourceName}`);
    const publish = context.publish && !large;
    const status: DealStatus = publish ? 'active' : 'pending_review';
    const note = publish
      ? `Collected from ${context.sourceName}`
      : large
        ? `Collected from ${context.sourceName}; unusually large discount, check it before approving`
        : `Collected from ${context.sourceName}; waiting for review`;
    let created: DealRecord;
    try {
      created = await this.deals.create({
        ...fields,
        status,
        statusHistory: [{ status, at: now, by: null, note }],
        lastVerifiedAt: publish ? observedAt : null,
        verifiedBy: null,
        publishedAt: publish ? now : null,
        rejectionReason: null,
        createdBy: null,
        updatedBy: null,
      });
    } catch (error) {
      // The same offer arrived twice at once: the first one wins.
      const twin = isDuplicateKeyError(error) && fields.dedupeKey ? await this.deals.findByDedupeKey(fields.dedupeKey) : null;
      if (twin) return { outcome: 'unchanged', dealId: twin._id.toString(), status: twin.status, superseded };
      throw error;
    }
    if (publish) await this.recordObservation(created, observedAt, null);
    return { outcome: 'created', dealId: created._id.toString(), status, superseded };
  }

  /** The same offer seen again: a live (or stale, once published) deal is re-verified; people's decisions stand. */
  private async seenAgain(existing: DealRecord, sourceName: string, observedAt: Date, now: Date): Promise<CollectedOutcome> {
    const dealId = existing._id.toString();
    const confirmable = existing.status === 'active' || (existing.status === 'stale' && !!existing.publishedAt);
    if (!confirmable || (existing.lastVerifiedAt && existing.lastVerifiedAt >= observedAt)) {
      return { outcome: 'unchanged', dealId, status: existing.status, superseded: 0 };
    }
    const updated =
      existing.status === 'stale'
        ? await this.deals.transition(
            existing._id,
            ['stale'],
            { status: 'active', lastVerifiedAt: observedAt, verifiedBy: null },
            { status: 'active', at: now, by: null, note: `Seen again at ${sourceName}` },
          )
        : await this.deals.update(existing._id, { lastVerifiedAt: observedAt, verifiedBy: null });
    if (!updated) return { outcome: 'unchanged', dealId, status: existing.status, superseded: 0 };
    // One observation per deal and day is enough for the price history.
    const last = await this.deals.lastObservationAt(existing._id);
    if (!last || last.toISOString().slice(0, 10) !== observedAt.toISOString().slice(0, 10)) await this.recordObservation(updated, observedAt, null);
    return { outcome: 'reverified', dealId, status: updated.status, superseded: 0 };
  }

  // ================================================================ public

  async listPublic(location: LocationContext, query: PublicDealQuery): Promise<{ items: DealDto[]; meta: PaginationMeta }> {
    const context = await this.publicContext(location);
    const filter: DealPublicFilter = { ...context.filter, timing: query.timing };

    if (query.category) {
      const category = this.visibleCategoryBySlug(context.visible, query.category);
      if (!category) throw AppError.notFound('Category not found');
      if (category.parentId) filter.subcategoryId = category._id;
      else filter.categoryId = category._id;
    }
    if (query.retailer) {
      const retailer = await this.retailers.findByCountryAndSlug(toObjectId(location.country.id), query.retailer);
      if (!retailer || context.filter.hiddenRetailerIds.some((id) => id.equals(retailer._id))) throw AppError.notFound('Retailer not found');
      filter.retailerId = retailer._id;
    }
    if (query.store) {
      const visibleRetailers = await this.retailers.findVisibleByCountry(toObjectId(location.country.id));
      const store = await this.stores.findVisibleBySlug(toObjectId(location.city.id), query.store, visibleRetailers.map((r) => r._id));
      if (!store) throw AppError.notFound('Store not found');
      filter.store = { id: store._id, retailerId: store.retailerId };
    }
    if (query.brand) filter.brandKey = tokenize(foldText(query.brand)).join(' ') || undefined;
    if (query.minDiscount) filter.minDiscount = query.minDiscount;
    if (query.maxPrice) {
      try {
        filter.maxPriceMinor = toMinorUnits(query.maxPrice, location.country.currencyCode);
      } catch (error) {
        if (!(error instanceof MoneyError)) throw error;
        throw AppError.invalidField('query.maxPrice', 'Enter a price like 5 or 4.99');
      }
    }
    if (query.expiresWithin) filter.expiresBefore = new Date(this.clock().getTime() + Number(query.expiresWithin) * 86_400_000);
    if (query.dealType) filter.promotionType = query.dealType;
    if (query.flyer) {
      const flyer = await this.flyers.findBySlug(query.flyer);
      if (!flyer || flyer.status !== 'published' || !flyer.cityIds.some((id) => id.equals(toObjectId(location.city.id)))) throw AppError.notFound('Flyer not found');
      filter.flyerId = flyer._id;
    }
    if (query.q) {
      const words = tokenize(foldText(query.q)).slice(0, 6);
      filter.searchPatterns = words.map((word) => new RegExp(`^${escapeRegExp(word)}`));
    }

    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([this.deals.listPublic(filter, query.sort, skip, limit), this.deals.countPublic(filter)]);
    return { items: await this.toPublicDtos(records, location, context.visible), meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  /** Filter choices for a city's deals page: retailers, categories, brands and stores that have live deals. */
  async facets(location: LocationContext): Promise<DealFacetsDto> {
    const context = await this.publicContext(location);
    const filter: DealPublicFilter = { ...context.filter, timing: 'current' };
    const counts = await this.deals.facets(filter);
    const retailers = await this.retailers.findByIds(counts.retailers.map((row) => row.id));
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    const subCounts = new Map(counts.subcategories.map((row) => [row.id.toString(), row.count]));
    const stores = await this.stores.findVisibleInCity(toObjectId(location.city.id), retailers.map((retailer) => retailer._id), 0, 200);

    return {
      retailers: counts.retailers
        .map((row) => ({ retailer: retailersById.get(row.id.toString()), count: row.count }))
        .filter((row): row is { retailer: RetailerRecord; count: number } => !!row.retailer)
        .map(({ retailer, count }) => ({ slug: retailer.slug, name: retailer.name, count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      categories: counts.categories
        .map((row) => ({ category: context.visible.byId.get(row.id.toString()), count: row.count }))
        .filter((row) => !!row.category)
        .sort((a, b) => a.category!.sortOrder - b.category!.sortOrder)
        .map(({ category, count }) => ({
          slug: category!.slug,
          name: category!.name,
          count,
          subcategories: [...context.visible.byId.values()]
            .filter((child) => child.parentId?.equals(category!._id) && subCounts.has(child._id.toString()))
            .map((child) => ({ slug: child.slug, name: child.name, count: subCounts.get(child._id.toString()) ?? 0 })),
        })),
      brands: counts.brands,
      stores: stores.map((store) => ({ slug: store.slug, name: store.name, retailerName: retailersById.get(store.retailerId.toString())?.name ?? '' })),
    };
  }

  /** Home page sections (spec 9.3, 9.7, 9.8). */
  async collection(location: LocationContext, name: DealCollection): Promise<DealDto[]> {
    const context = await this.publicContext(location);
    const filter: DealPublicFilter = { ...context.filter, timing: 'current' };
    let sort: DealSort;
    switch (name) {
      case 'featured': // the biggest savings for everyone
        filter.onlyWithDiscount = true;
        filter.excludePromotionType = 'member_price';
        sort = 'savings_desc';
        break;
      case 'recent':
        sort = 'newest';
        break;
      case 'top-discounts':
        filter.onlyWithDiscount = true;
        sort = 'discount_desc';
        break;
      case 'expiring-soon':
        filter.onlyWithExpiry = true;
        sort = 'expiring_soon';
        break;
    }
    const records = await this.deals.listPublic(filter, sort, 0, COLLECTION_LIMIT);
    return this.toPublicDtos(records, location, context.visible);
  }

  /** Current offers for a product in a city, cheapest first, with the lowest price and spread (spec 12.1). */
  async offersForProduct(location: LocationContext, productSlug: string): Promise<ProductOffersDto> {
    const product = await this.catalogue.getPublic(location, productSlug);
    const context = await this.publicContext(location);
    const records = await this.deals.listPublic({ ...context.filter, timing: 'current', productId: toObjectId(product.id) }, 'price_asc', 0, 100);
    const dtos = await this.toPublicDtos(records, location, context.visible);
    const byId = new Map(records.map((record) => [record._id.toString(), record]));
    const comparable = (dto: DealDto) => {
      const record = byId.get(dto.id)!;
      return comparablePriceMinor(record.effectivePriceMinor, record.priceUnit);
    };
    const offers = dtos.filter((dto) => dto.promotionType !== 'member_price').sort((a, b) => comparable(a) - comparable(b));
    const memberOffers = dtos.filter((dto) => dto.promotionType === 'member_price').sort((a, b) => comparable(a) - comparable(b));
    const first = offers[0];
    const last = offers.at(-1);
    return {
      currencyCode: location.country.currencyCode,
      offers,
      memberOffers,
      lowest: first ? { dealId: first.id, comparablePriceMinor: comparable(first) } : null,
      highest: last ? { dealId: last.id, comparablePriceMinor: comparable(last) } : null,
      spreadMinor: first && last && offers.length > 1 ? comparable(last) - comparable(first) : null,
      comparedPer: product.soldBy === 'weight' ? 'kg' : 'item',
    };
  }

  /** Verified price observations for a product in a city (spec 12.2). Gaps stay gaps. */
  async priceHistory(location: LocationContext, productSlug: string, days: number): Promise<PriceHistoryDto> {
    const product = await this.catalogue.getPublic(location, productSlug);
    const since = new Date(this.clock().getTime() - days * 86_400_000);
    const observations = await this.deals.observationsForProduct(toObjectId(product.id), toObjectId(location.city.id), since);
    const retailers = new Map((await this.retailers.findByIds([...new Set(observations.map((o) => o.retailerId.toString()))].map(toObjectId))).map((r) => [r._id.toString(), r]));
    const storeIds = observations.map((o) => o.storeId).filter((id): id is Types.ObjectId => !!id);
    const stores = new Map((await this.stores.findByIds(storeIds)).map((s) => [s._id.toString(), s]));

    const series = new Map<string, PriceHistoryDto['series'][number]>();
    for (const observation of observations) {
      const retailer = retailers.get(observation.retailerId.toString());
      if (!retailer) continue;
      const store = observation.storeId ? stores.get(observation.storeId.toString()) : undefined;
      const key = `${observation.retailerId.toString()}:${observation.storeId?.toString() ?? observation.scope}`;
      let entry = series.get(key);
      if (!entry) {
        entry = {
          retailer: { id: retailer._id.toString(), name: retailer.name },
          store: store ? { id: store._id.toString(), name: store.name } : null,
          scope: observation.scope,
          points: [],
        };
        series.set(key, entry);
      }
      entry.points.push({
        observedAt: observation.observedAt.toISOString(),
        comparablePriceMinor: comparablePriceMinor(observation.effectivePriceMinor, observation.priceUnit),
        regularPriceMinor: observation.regularPriceMinor === null ? null : comparablePriceMinor(observation.regularPriceMinor, observation.priceUnit),
        promotionType: observation.promotionType,
        validFrom: observation.startsAt?.toISOString() ?? null,
        validUntil: observation.expiresAt?.toISOString() ?? null,
      });
    }
    const distinctDays = new Set(observations.map((o) => o.observedAt.toISOString().slice(0, 10))).size;
    return {
      currencyCode: location.country.currencyCode,
      comparedPer: product.soldBy === 'weight' ? 'kg' : 'item',
      series: [...series.values()],
      coverage: {
        observations: observations.length,
        from: observations[0]?.observedAt.toISOString() ?? null,
        to: observations.at(-1)?.observedAt.toISOString() ?? null,
        distinctDays,
        retailers: new Set(observations.map((o) => o.retailerId.toString())).size,
        sufficient: observations.length >= 2 && distinctDays >= 2,
      },
    };
  }

  /** The cheapest current offer (for everyone) per product, for search results: one query for all products. */
  async bestOffers(location: LocationContext, productIds: Types.ObjectId[]): Promise<Map<string, { offer: DealDto; offerCount: number }>> {
    if (productIds.length === 0) return new Map();
    const context = await this.publicContext(location);
    const filter: DealPublicFilter = { ...context.filter, timing: 'current', productIds, excludePromotionType: 'member_price' };
    const rows = await this.deals.cheapestPerProduct(filter);
    const counts = new Map(rows.map((row) => [row.deal._id.toString(), row.count]));
    const dtos = await this.toPublicDtos(
      rows.map((row) => row.deal),
      location,
      context.visible,
    );
    return new Map(dtos.map((dto) => [dto.product.id, { offer: dto, offerCount: counts.get(dto.id) ?? 1 }]));
  }

  /**
   * Every current offer for everyone (member prices excluded) for these products in the city, with
   * the city's open stores of the retailers concerned: the input of the cheapest basket (spec 17).
   */
  async basketOffers(location: LocationContext, productIds: Types.ObjectId[]): Promise<{ deals: DealRecord[]; stores: StoreRecord[]; retailers: RetailerRecord[] }> {
    if (productIds.length === 0) return { deals: [], stores: [], retailers: [] };
    const context = await this.publicContext(location);
    const deals = await this.deals.listPublic({ ...context.filter, timing: 'current', productIds, excludePromotionType: 'member_price' }, 'price_asc', 0, 5000);
    const retailerIds = [...new Map(deals.map((deal) => [deal.retailerId.toString(), deal.retailerId])).values()];
    const [retailers, stores] = await Promise.all([
      this.retailers.findByIds(retailerIds),
      this.stores.findVisibleInCity(toObjectId(location.city.id), retailerIds, 0, 1000),
    ]);
    return { deals, stores, retailers };
  }

  // ================================================================ helpers

  private async findOrThrow(id: string): Promise<DealRecord> {
    const deal = await this.deals.findById(id);
    if (!deal) throw AppError.notFound('Deal not found');
    return deal;
  }

  private definedOnly(patch: DealPatch): Partial<DealInput> {
    return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<DealInput>;
  }

  /** A stored deal as form input (prices back to decimal strings). */
  private toInput(deal: DealRecord): DealInput {
    return {
      productId: deal.productId.toString(),
      retailerId: deal.retailerId.toString(),
      scope: deal.scope,
      storeId: deal.storeId?.toString() ?? null,
      cityId: deal.scope === 'city' ? (deal.cityIds[0]?.toString() ?? null) : null,
      regionId: deal.regionId?.toString() ?? null,
      promotionType: deal.promotionType,
      priceUnit: deal.priceUnit,
      regularPrice: deal.regularPriceMinor === null ? null : fromMinorUnits(deal.regularPriceMinor, deal.currencyCode),
      salePrice: fromMinorUnits(deal.salePriceMinor, deal.currencyCode),
      multiBuyQuantity: deal.multiBuyQuantity,
      title: deal.title,
      description: deal.description,
      conditions: deal.conditions,
      startDate: deal.startDate,
      expiryDate: deal.expiryDate,
      sourceUrl: deal.source.sourceUrl,
      sourceNote: deal.source.note,
      flyerId: deal.source.flyerId?.toString() ?? null,
      flyerPage: deal.source.flyerPage ?? null,
    };
  }

  /** Validates every rule and resolves where the offer applies; returns the document fields. */
  private async prepare(input: DealInput, existing: DealRecord | null, options: SaveOptions, now: Date, checkDuplicate = true): Promise<PreparedDeal> {
    const product = await this.products.findById(input.productId);
    if (!product || product.mergedIntoId) throw AppError.invalidField('body.productId', 'Choose a catalogue product');
    if (product.archivedAt) throw AppError.invalidField('body.productId', 'This product is archived. Restore it before adding offers.');
    const retailer = await this.retailers.findById(input.retailerId);
    if (!retailer) throw AppError.invalidField('body.retailerId', 'Choose a retailer');
    if (retailer.archivedAt) throw AppError.invalidField('body.retailerId', 'This retailer is archived');
    if (!product.countryCodes.includes(retailer.countryCode)) {
      throw AppError.invalidField('body.productId', `This product is not sold in ${retailer.countryCode}, the retailer's country`);
    }
    const country = await this.countries.findById(retailer.countryId);
    if (!country) throw AppError.internal(new Error(`Country ${retailer.countryId.toString()} missing`));

    // Where the price applies.
    const area = await resolveOfferArea({ stores: this.stores, cities: this.cities, regions: this.regions }, retailer, country, input);
    const { storeId, regionId, cities, timezone } = area;
    const flyer = await this.flyerReference(input, retailer);

    // What one price unit is.
    const priceUnit: PriceUnit = input.priceUnit ?? (product.soldBy === 'weight' ? 'kg' : 'item');
    if (product.soldBy === 'weight' && priceUnit === 'item') {
      throw AppError.invalidField('body.priceUnit', 'This product is sold by weight: enter the price per kg or per lb');
    }
    if (product.soldBy !== 'weight' && priceUnit !== 'item') {
      throw AppError.invalidField('body.priceUnit', 'This product is sold by the package or piece: enter the price per item');
    }
    if (input.promotionType === 'member_price' && !input.conditions) {
      throw AppError.invalidField('body.conditions', 'Say who gets this price, e.g. "PC Optimum members"');
    }
    if (input.promotionType === 'multi_buy' && priceUnit !== 'item') {
      throw AppError.invalidField('body.promotionType', 'Multi-buy offers are for items, not for prices by weight');
    }

    // Prices.
    const priced = computePrices({
      promotionType: input.promotionType,
      regularPrice: input.regularPrice ?? null,
      salePrice: input.salePrice,
      multiBuyQuantity: input.multiBuyQuantity ?? null,
      currencyCode: retailer.currencyCode,
    });
    if (!priced.ok) {
      throw AppError.validation(
        priced.problems.map((problem) => ({ path: `body.${problem.field}`, message: problem.message })),
        priced.problems[0]!.message,
      );
    }
    if (priced.largeDiscount && !options.confirmLargeDiscount) {
      throw new AppError(400, ErrorCodes.VALIDATION_ERROR, 'Unusually large discount', {
        details: [
          {
            path: 'body.salePrice',
            code: 'confirm_large_discount',
            message: `A ${priced.prices.discountPercentage}% discount is unusual. Check both prices against the source, then confirm.`,
          },
        ],
      });
    }

    // Dates (unknown stays unknown).
    const validity = resolveValidity(input.startDate ?? null, input.expiryDate ?? null, timezone, now, { allowEnded: false });
    if (!validity.ok) {
      throw AppError.validation(validity.problems.map((problem) => ({ path: `body.${problem.field}`, message: problem.message })), validity.problems[0]!.message);
    }

    // Provenance.
    const sourceUrl = input.sourceUrl ?? flyer?.record.flyerUrl ?? null;
    const sourceNote = input.sourceNote ?? null;
    if (!sourceUrl && !sourceNote) {
      throw AppError.invalidField('body.sourceUrl', 'Add the link to the offer (flyer or product page), or describe where it was seen');
    }

    const cityIds = cities.map((city) => city._id);
    const fields: PreparedDeal['fields'] = {
      productId: product._id,
      retailerId: retailer._id,
      storeId,
      scope: input.scope,
      countryId: retailer.countryId,
      countryCode: retailer.countryCode,
      regionId,
      cityIds,
      currencyCode: retailer.currencyCode,
      timezone,
      promotionType: input.promotionType,
      priceUnit,
      ...priced.prices,
      title: input.title ?? null,
      description: input.description ?? null,
      conditions: input.conditions ?? null,
      startDate: input.startDate ?? null,
      expiryDate: input.expiryDate ?? null,
      startsAt: validity.validity.startsAt,
      expiresAt: validity.validity.expiresAt,
      // Editing a collected deal keeps where it came from.
      source:
        existing?.source.type === 'collected'
          ? { ...existing.source, sourceUrl: sourceUrl ?? existing.source.sourceUrl, note: sourceNote, flyerId: flyer?.record._id ?? null, flyerPage: flyer?.page ?? null }
          : { type: 'manual', sourceId: null, syncRunId: null, externalId: null, sourceUrl, note: sourceNote, flyerId: flyer?.record._id ?? null, flyerPage: flyer?.page ?? null },
      product: productFacets(product),
      dedupeKey: null,
    };
    fields.dedupeKey = dedupeKeyOf({ ...fields, _id: existing?._id ?? new Types.ObjectId() } as DealRecord);

    const twin = checkDuplicate ? await this.deals.findByDedupeKey(fields.dedupeKey) : null;
    if (twin && !twin._id.equals(existing?._id ?? new Types.ObjectId())) {
      throw new AppError(409, ErrorCodes.CONFLICT, 'This offer has already been entered (same product, place, price and dates).', {
        context: { dealId: twin._id.toString() },
      });
    }
    return { fields, product };
  }

  /** The flyer an offer is taken from: one of the retailer's flyers that is not withdrawn. */
  private async flyerReference(input: DealInput, retailer: RetailerRecord): Promise<{ record: FlyerRecord; page: number | null } | null> {
    if (!input.flyerId) return null;
    const flyer = await this.flyers.findById(input.flyerId);
    if (!flyer || !flyer.retailerId.equals(retailer._id)) throw AppError.invalidField('body.flyerId', `Choose one of ${retailer.name}'s flyers`);
    if (flyer.status === 'withdrawn') throw AppError.invalidField('body.flyerId', 'This flyer was withdrawn: offers can no longer be taken from it');
    const page = input.flyerPage ?? null;
    if (page !== null && flyer.pages.length > 0 && page > flyer.pages.length) {
      throw AppError.invalidField('body.flyerPage', `This flyer has ${flyer.pages.length} page${flyer.pages.length === 1 ? '' : 's'}`);
    }
    return { record: flyer, page };
  }

  /** Product, retailer and store must still be live before a deal is published. */
  private async assertPublishable(deal: DealRecord): Promise<void> {
    const [product, retailer, store] = await Promise.all([
      this.products.findById(deal.productId),
      this.retailers.findById(deal.retailerId),
      deal.storeId ? this.stores.findById(deal.storeId) : Promise.resolve(null),
    ]);
    if (!product || product.archivedAt || product.mergedIntoId) throw AppError.conflict('The product of this deal is archived or merged.');
    if (!retailer || retailer.archivedAt) throw AppError.conflict('The retailer of this deal is archived.');
    if (deal.storeId && (!store || store.archivedAt)) throw AppError.conflict('The store of this deal is archived.');
  }

  private async recordObservation(deal: DealRecord, at: Date, by: Types.ObjectId | null): Promise<void> {
    await this.deals.recordObservation({
      dealId: deal._id,
      productId: deal.productId,
      retailerId: deal.retailerId,
      storeId: deal.storeId,
      scope: deal.scope,
      cityIds: deal.cityIds,
      currencyCode: deal.currencyCode,
      promotionType: deal.promotionType,
      priceUnit: deal.priceUnit,
      effectivePriceMinor: deal.effectivePriceMinor,
      salePriceMinor: deal.salePriceMinor,
      multiBuyQuantity: deal.multiBuyQuantity,
      regularPriceMinor: deal.regularPriceMinor,
      startsAt: deal.startsAt,
      expiresAt: deal.expiresAt,
      observedAt: at,
      observedBy: by,
    });
  }

  private mapDuplicate(error: unknown): unknown {
    if (isDuplicateKeyError(error)) return AppError.conflict('This offer has already been entered (same product, place, price and dates).');
    return error;
  }

  private visibleCategoryBySlug(visible: VisibleCategories, slug: string) {
    const category = [...visible.byId.values()].find((candidate) => candidate.slug === slug);
    if (!category) return null;
    const isVisible = [...visible.topLevelIds, ...visible.subcategoryIds].some((id) => id.equals(category._id));
    return isVisible ? category : null;
  }

  /** Visibility rules shared by every public read of a city's deals. */
  private async publicContext(location: LocationContext): Promise<{ filter: Omit<DealPublicFilter, 'timing'>; visible: VisibleCategories }> {
    const [visible, hiddenRetailerIds, hiddenStoreIds] = await Promise.all([
      this.categories.visibleCategories(location.country.code),
      this.retailers.findHiddenIdsByCountry(toObjectId(location.country.id)),
      this.stores.findHiddenIdsInCity(toObjectId(location.city.id)),
    ]);
    return {
      visible,
      filter: {
        cityId: toObjectId(location.city.id),
        countryCode: location.country.code,
        now: this.clock(),
        visibleCategoryIds: visible.topLevelIds,
        visibleSubcategoryIds: visible.subcategoryIds,
        hiddenRetailerIds,
        hiddenStoreIds,
      },
    };
  }

  private async toPublicDtos(records: DealRecord[], location: LocationContext, visible: VisibleCategories): Promise<DealDto[]> {
    if (records.length === 0) return [];
    const [products, retailers, stores] = await Promise.all([
      this.products.findByIds(records.map((record) => record.productId)),
      this.retailers.findByIds(records.map((record) => record.retailerId)),
      this.stores.findByIds(records.map((record) => record.storeId).filter((id): id is Types.ObjectId => !!id)),
    ]);
    const productsById = new Map(products.map((product) => [product._id.toString(), product]));
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    const storesById = new Map(stores.map((store) => [store._id.toString(), store]));
    const summaries = new Map<string, CategorySummaryDto>();
    const summary = (id: Types.ObjectId | null): CategorySummaryDto | null => {
      if (!id) return null;
      const key = id.toString();
      if (!summaries.has(key)) {
        const category = visible.byId.get(key);
        if (category) summaries.set(key, toCategorySummaryDto(category, location));
      }
      return summaries.get(key) ?? null;
    };

    const dtos: DealDto[] = [];
    for (const record of records) {
      const product = productsById.get(record.productId.toString());
      const retailer = retailersById.get(record.retailerId.toString());
      const category = product ? summary(product.categoryId) : null;
      if (!product || !retailer || !category) continue;
      const store = record.storeId ? (storesById.get(record.storeId.toString()) ?? null) : null;
      const summaryDto = toProductSummaryDto(product, category, summary(product.subcategoryId), location);
      dtos.push(toDealDto(record, summaryDto, product.size ? { netValue: product.size.netValue, netUnit: product.size.netUnit } : null, retailer, store, location));
    }
    return dtos;
  }

  private async toAdminDtos(records: DealRecord[]): Promise<AdminDealDto[]> {
    if (records.length === 0) return [];
    const now = this.clock();
    const userIds = records.flatMap((record) => [record.verifiedBy, ...record.statusHistory.map((change) => change.by)]).filter((id): id is Types.ObjectId => !!id);
    const cityIds = records.flatMap((record) => record.cityIds);
    const sourceIds = records.map((record) => record.source.sourceId).filter((id): id is Types.ObjectId => !!id);
    const flyerIds = records.map((record) => record.source.flyerId).filter((id): id is Types.ObjectId => !!id);
    const [products, retailers, stores, cities, regions, users, tree, sources, flyers] = await Promise.all([
      this.products.findByIds(records.map((record) => record.productId)),
      this.retailers.findByIds(records.map((record) => record.retailerId)),
      this.stores.findByIds(records.map((record) => record.storeId).filter((id): id is Types.ObjectId => !!id)),
      this.cities.findByIds([...new Map(cityIds.map((id) => [id.toString(), id])).values()]),
      this.regions.findByIds(records.map((record) => record.regionId).filter((id): id is Types.ObjectId => !!id)),
      this.users.findByIds([...new Map(userIds.map((id) => [id.toString(), id])).values()]),
      this.locations.getTree().catch(() => []),
      this.sources.findByIds([...new Map(sourceIds.map((id) => [id.toString(), id])).values()]),
      this.flyers.findByIds([...new Map(flyerIds.map((id) => [id.toString(), id])).values()]),
    ]);
    const flyersById = new Map(flyers.map((flyer) => [flyer._id.toString(), flyer]));
    const index = <T extends { _id: Types.ObjectId }>(items: T[]) => new Map(items.map((item) => [item._id.toString(), item]));
    const sourcesById = index(sources);
    const productsById = index(products);
    const retailersById = index(retailers);
    const storesById = index(stores);
    const citiesById = index(cities);
    const regionsById = index(regions);
    const usersById = index(users);
    const launched = new Map<string, string>();
    for (const country of tree) {
      for (const region of country.regions) {
        for (const city of region.cities) launched.set(city.id, `/${country.slug}/${region.slug}/${city.slug}`);
      }
    }
    const userRef = (id: Types.ObjectId | null) => {
      const user = id ? usersById.get(id.toString()) : undefined;
      return user ? { id: user._id.toString(), name: user.name } : null;
    };

    return records.map((record): AdminDealDto => {
      const product = productsById.get(record.productId.toString());
      const retailer = retailersById.get(record.retailerId.toString());
      const store: StoreRecord | undefined = record.storeId ? storesById.get(record.storeId.toString()) : undefined;
      const region = record.regionId ? regionsById.get(record.regionId.toString()) : undefined;
      const running = isRunning({ startsAt: record.startsAt, expiresAt: record.expiresAt }, now);
      const cityPath = record.cityIds.map((id) => launched.get(id.toString())).find(Boolean) ?? null;

      const reasons: string[] = [];
      if (record.status !== 'active') reasons.push(`Status: ${STATUS_LABELS[record.status]}`);
      if (record.startsAt && record.startsAt > now) reasons.push(`Starts on ${record.startDate}`);
      if (record.expiresAt && record.expiresAt <= now) reasons.push('The offer period has ended');
      if (!record.product.visible) reasons.push('The product is hidden');
      if (!retailer || !retailer.enabled || retailer.archivedAt) reasons.push('The retailer is hidden');
      if (record.storeId && (!store || !store.enabled || store.archivedAt)) reasons.push('The store is hidden');
      if (!cityPath) reasons.push('Not in a launched city yet');

      return {
        id: record._id.toString(),
        status: record.status,
        availableActions: DEAL_ACTIONS.filter((action) => canApply(action, record.status)),
        product: {
          id: record.productId.toString(),
          displayName: product ? productDisplayName(product) : record.product.name,
          slug: product?.slug ?? '',
          size: product?.size?.display ?? null,
          soldBy: record.product.soldBy,
          visible: record.product.visible,
        },
        retailer: {
          id: record.retailerId.toString(),
          name: retailer?.name ?? 'Unknown retailer',
          countryCode: record.countryCode,
          enabled: retailer?.enabled ?? false,
          archived: !!retailer?.archivedAt,
        },
        store: record.storeId
          ? { id: record.storeId.toString(), name: store?.name ?? 'Unknown store', enabled: store?.enabled ?? false, archived: !!store?.archivedAt }
          : null,
        scope: record.scope,
        region: region ? { id: region._id.toString(), name: region.name } : null,
        cities: record.cityIds.map((id) => ({ id: id.toString(), name: citiesById.get(id.toString())?.name ?? 'Unknown city' })),
        currencyCode: record.currencyCode,
        timezone: record.timezone,
        promotionType: record.promotionType,
        priceUnit: record.priceUnit,
        regularPriceMinor: record.regularPriceMinor,
        salePriceMinor: record.salePriceMinor,
        multiBuyQuantity: record.multiBuyQuantity,
        effectivePriceMinor: record.effectivePriceMinor,
        discountPercentage: record.discountPercentage,
        savingsMinor: record.savingsMinor,
        unitPrice: unitPrice(record.effectivePriceMinor, record.priceUnit, product?.size ? { netValue: product.size.netValue, netUnit: product.size.netUnit } : null),
        title: record.title,
        description: record.description,
        conditions: record.conditions,
        startDate: record.startDate,
        expiryDate: record.expiryDate,
        startsAt: record.startsAt?.toISOString() ?? null,
        expiresAt: record.expiresAt?.toISOString() ?? null,
        running,
        source: {
          type: record.source.type,
          sourceId: record.source.sourceId?.toString() ?? null,
          sourceName: record.source.sourceId ? (sourcesById.get(record.source.sourceId.toString())?.name ?? 'Deleted source') : null,
          syncRunId: record.source.syncRunId?.toString() ?? null,
          externalId: record.source.externalId ?? null,
          sourceUrl: record.source.sourceUrl,
          note: record.source.note,
          flyer: flyerRef(record.source.flyerId ? flyersById.get(record.source.flyerId.toString()) : undefined, record.source.flyerPage ?? null),
        },
        lastVerifiedAt: record.lastVerifiedAt?.toISOString() ?? null,
        verifiedBy: userRef(record.verifiedBy),
        publishedAt: record.publishedAt?.toISOString() ?? null,
        rejectionReason: record.rejectionReason,
        statusHistory: record.statusHistory.map((change) => ({
          status: change.status,
          at: change.at.toISOString(),
          by: userRef(change.by),
          note: change.note,
        })),
        publiclyVisible: reasons.length === 0,
        hiddenReasons: reasons,
        publicPath: cityPath && product ? `${cityPath}/products/${product.slug}` : null,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
      };
    });
  }
}

export const dealService = new DealService();
