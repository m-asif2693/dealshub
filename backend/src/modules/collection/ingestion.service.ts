import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type MatchPreview, type MatchService, matchService } from '../catalogue/matching/match.service';
import { normalizeBarcode } from '../catalogue/normalization/gtin';
import { brandKey } from '../catalogue/normalization/identity';
import { foldText } from '../catalogue/normalization/text';
import { type CityRepository, cityRepository } from '../cities/city.repository';
import type { DealInput } from '../deals/deal.service';
import { type DealService, dealService } from '../deals/deal.service';
import { type FlyerRepository, flyerRepository } from '../flyers/flyer.repository';
import { type FlyerService, flyerService } from '../flyers/flyer.service';
import type { LinkMethod, ListingReviewRecord } from '../listing-reviews/listing-review.models';
import { type ListingReviewRepository, listingReviewRepository } from '../listing-reviews/listing-review.repository';
import { productDisplayName } from '../products/product.dto';
import type { ProductRecord } from '../products/product.model';
import { type ProductRepository, productRepository } from '../products/product.repository';
import { type ProductService, productService } from '../products/product.service';
import { type RegionRepository, regionRepository } from '../regions/region.repository';
import type { RetailerRecord } from '../retailers/retailer.model';
import { type RetailerRepository, retailerRepository } from '../retailers/retailer.repository';
import { TRUSTED_FEED_METHODS } from '../sources/source-rules';
import type { SourceRecord } from '../sources/source.model';
import { type SourceRepository, sourceRepository } from '../sources/source.repository';
import { type StoreRepository, storeRepository } from '../stores/store.repository';
import type { IngestionRejectionAttrs, RecordOutcome, SyncRunCounts } from './collection.models';
import { type CollectedFlyer, collectedFlyerSchema, type CollectedRecord, collectedRecordSchema } from './ingestion.validation';

export interface Reason {
  path: string | null;
  message: string;
}

export interface RecordResult {
  index: number;
  /** offer (default) or flyer. */
  kind?: 'flyer';
  externalId: string | null;
  outcome: RecordOutcome;
  dealId?: string;
  flyerId?: string;
  reviewId?: string;
  reasons?: Reason[];
}

export interface BatchResult {
  results: RecordResult[];
  counts: Partial<SyncRunCounts>;
  rejections: Omit<IngestionRejectionAttrs, 'createdAt'>[];
}

/** Offers older than this are not accepted (they cannot be called current). */
const MAX_OBSERVATION_AGE_MS = 7 * 86_400_000;
const MAX_CLOCK_SKEW_MS = 10 * 60_000;
const MAX_STORED_RECORD_CHARS = 8000;

/**
 * Identifies a listing at a source: its product id there, else its barcode, else brand, name and
 * size. Reviewers' decisions are remembered under this key.
 */
export function listingKeyOf(product: CollectedRecord['product']): string {
  if (product.externalProductId) return `product:${product.externalProductId}`;
  const barcode = product.barcode ? normalizeBarcode(product.barcode) : null;
  if (barcode?.ok) return `gtin:${barcode.gtin}`;
  const text = [brandKey(product.brand) ?? '', foldText(product.name), foldText(product.size ?? '')].join('|');
  return `text:${createHash('sha256').update(text).digest('hex').slice(0, 40)}`;
}

function truncateRecord(record: unknown): unknown {
  try {
    const json = JSON.stringify(record);
    if (json === undefined) return null;
    return json.length <= MAX_STORED_RECORD_CHARS ? record : { truncated: true, preview: json.slice(0, MAX_STORED_RECORD_CHARS) };
  } catch {
    return { unreadable: true };
  }
}

function errorReasons(error: unknown): Reason[] | null {
  if (!(error instanceof AppError) || error.statusCode >= 500) return null;
  if (error.details && error.details.length > 0) {
    return error.details.map((detail) => ({ path: detail.path?.replace(/^body\./, '') ?? null, message: detail.message }));
  }
  return [{ path: null, message: error.message }];
}

function externalIdOf(value: unknown): string | null {
  return value && typeof value === 'object' && typeof (value as { externalId?: unknown }).externalId === 'string'
    ? (value as { externalId: string }).externalId.slice(0, 200)
    : null;
}

function isFlyerRecord(value: unknown): boolean {
  return !!value && typeof value === 'object' && (value as { kind?: unknown }).kind === 'flyer';
}

function isLive(product: ProductRecord | null): product is ProductRecord {
  return !!product && !product.archivedAt && !product.mergedIntoId;
}

interface ProductMatch {
  product: ProductRecord;
  method: LinkMethod;
}

/**
 * Turns collected records into deals (docs/DATA_COLLECTION.md §2): every record is validated again,
 * placed (store, city, region or country), matched to a catalogue product (a remembered link, the
 * barcode, or an exact match; anything uncertain is held for a person), and saved through the same
 * deal rules as entered offers.
 */
export class IngestionService {
  constructor(
    private readonly deals: DealService = dealService,
    private readonly matcher: MatchService = matchService,
    private readonly listings: ListingReviewRepository = listingReviewRepository,
    private readonly products: ProductRepository = productRepository,
    private readonly catalogue: ProductService = productService,
    private readonly stores: StoreRepository = storeRepository,
    private readonly cities: CityRepository = cityRepository,
    private readonly regions: RegionRepository = regionRepository,
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly sources: SourceRepository = sourceRepository,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
    private readonly flyerRecords: FlyerRepository = flyerRepository,
    private readonly flyers: FlyerService = flyerService,
  ) {}

  async processBatch(source: SourceRecord, retailer: RetailerRecord, syncRunId: Types.ObjectId, records: unknown[]): Promise<BatchResult> {
    const results: RecordResult[] = [];
    const counts: Partial<SyncRunCounts> = { submitted: records.length };
    const rejections: BatchResult['rejections'] = [];
    for (const [index, raw] of records.entries()) {
      const { result, superseded } = isFlyerRecord(raw)
        ? { result: await this.processFlyer(source, retailer, syncRunId, index, raw), superseded: 0 }
        : await this.processRecord(source, retailer, syncRunId, index, raw);
      results.push(result);
      const countKey = result.kind === 'flyer' && result.outcome === 'created' ? 'flyersCreated' : result.kind === 'flyer' && result.outcome === 'reverified' ? 'flyersReverified' : result.outcome;
      counts[countKey] = (counts[countKey] ?? 0) + 1;
      if (superseded) counts.superseded = (counts.superseded ?? 0) + superseded;
      if (result.outcome === 'rejected') {
        rejections.push({
          sourceId: source._id,
          syncRunId,
          externalId: result.externalId,
          stage: 'api',
          reasons: result.reasons ?? [],
          record: truncateRecord(raw),
        });
      }
    }
    return { results, counts, rejections };
  }

  private async processRecord(
    source: SourceRecord,
    retailer: RetailerRecord,
    syncRunId: Types.ObjectId,
    index: number,
    raw: unknown,
  ): Promise<{ result: RecordResult; superseded: number }> {
    const externalIdOf = (value: unknown) =>
      value && typeof value === 'object' && typeof (value as { externalId?: unknown }).externalId === 'string'
        ? ((value as { externalId: string }).externalId.slice(0, 200) ?? null)
        : null;
    const reject = (reasons: Reason[]) => ({ result: { index, externalId: externalIdOf(raw), outcome: 'rejected' as const, reasons }, superseded: 0 });

    const parsed = collectedRecordSchema.safeParse(raw);
    if (!parsed.success) {
      return reject(parsed.error.issues.slice(0, 10).map((issue) => ({ path: issue.path.map(String).join('.') || null, message: issue.message })));
    }
    const record = parsed.data;
    const now = this.clock();
    if (record.currencyCode !== retailer.currencyCode) {
      return reject([{ path: 'currencyCode', message: `${retailer.name} prices are in ${retailer.currencyCode}, not ${record.currencyCode}` }]);
    }
    const observedAt = new Date(record.observedAt);
    if (observedAt.getTime() > now.getTime() + MAX_CLOCK_SKEW_MS) return reject([{ path: 'observedAt', message: 'The observation time is in the future' }]);
    if (observedAt.getTime() < now.getTime() - MAX_OBSERVATION_AGE_MS) return reject([{ path: 'observedAt', message: 'The offer was read more than 7 days ago' }]);

    const match = await this.matchProduct(source, record);
    if ('rejected' in match) return reject(match.rejected);
    if ('preview' in match) {
      const review = await this.hold(source, retailer, syncRunId, record, match.preview, now);
      return { result: { index, externalId: record.externalId, outcome: 'held', reviewId: review._id.toString() }, superseded: 0 };
    }
    return this.applyOffer(source, retailer, syncRunId, index, record, match);
  }

  /** A weekly flyer: validated, placed and saved (created as a draft, or updated when seen again). */
  private async processFlyer(source: SourceRecord, retailer: RetailerRecord, syncRunId: Types.ObjectId, index: number, raw: unknown): Promise<RecordResult> {
    const externalId = externalIdOf(raw);
    const reject = (reasons: Reason[]): RecordResult => ({ index, kind: 'flyer', externalId, outcome: 'rejected', reasons });
    const parsed = collectedFlyerSchema.safeParse(raw);
    if (!parsed.success) {
      return reject(parsed.error.issues.slice(0, 10).map((issue) => ({ path: issue.path.map(String).join('.') || null, message: issue.message })));
    }
    const record: CollectedFlyer = parsed.data;
    const now = this.clock();
    const observedAt = new Date(record.observedAt);
    if (observedAt.getTime() > now.getTime() + MAX_CLOCK_SKEW_MS) return reject([{ path: 'observedAt', message: 'The observation time is in the future' }]);
    if (observedAt.getTime() < now.getTime() - MAX_OBSERVATION_AGE_MS) return reject([{ path: 'observedAt', message: 'The flyer was read more than 7 days ago' }]);
    const place = await this.resolvePlace(retailer, record);
    if ('rejected' in place) return reject(place.rejected);
    try {
      const saved = await this.flyers.saveCollected(source, retailer, syncRunId, {
        externalId: record.externalId,
        title: record.title,
        flyerUrl: record.url,
        documentUrl: record.documentUrl ?? null,
        startDate: record.startDate,
        expiryDate: record.expiryDate,
        scope: record.scope,
        storeId: place.storeId,
        cityId: place.cityId,
        regionId: place.regionId,
        observedAt,
      });
      return { index, kind: 'flyer', externalId, outcome: saved.outcome === 'created' ? 'created' : saved.outcome === 'updated' ? 'reverified' : 'unchanged', flyerId: saved.flyerId };
    } catch (error) {
      const reasons = errorReasons(error);
      if (!reasons) throw error;
      return reject(reasons);
    }
  }

  /** Saves a matched offer as a deal (shared by ingestion and released held offers). */
  private async applyOffer(
    source: SourceRecord,
    retailer: RetailerRecord,
    syncRunId: Types.ObjectId,
    index: number,
    record: CollectedRecord,
    match: ProductMatch,
  ): Promise<{ result: RecordResult; superseded: number }> {
    const place = await this.resolvePlace(retailer, record);
    if ('rejected' in place) return { result: { index, externalId: record.externalId, outcome: 'rejected', reasons: place.rejected }, superseded: 0 };
    let flyerId: string | null = null;
    if (record.flyerId) {
      const flyer = await this.flyerRecords.findBySourceAndExternalId(source._id, record.flyerId);
      if (!flyer) {
        const reasons = [{ path: 'flyerId', message: `Unknown flyer "${record.flyerId}": send the flyer before its offers` }];
        return { result: { index, externalId: record.externalId, outcome: 'rejected', reasons }, superseded: 0 };
      }
      flyerId = flyer._id.toString();
    }

    const input: DealInput = {
      productId: match.product._id.toString(),
      retailerId: retailer._id.toString(),
      scope: record.scope,
      storeId: place.storeId,
      cityId: place.cityId,
      regionId: place.regionId,
      promotionType: record.promotionType,
      priceUnit: record.priceUnit ?? undefined,
      regularPrice: record.regularPrice ?? null,
      salePrice: record.salePrice,
      multiBuyQuantity: record.multiBuyQuantity ?? null,
      title: record.title ?? null,
      description: record.description ?? null,
      conditions: record.conditions ?? null,
      startDate: record.startDate ?? null,
      expiryDate: record.expiryDate ?? null,
      sourceUrl: record.url,
      sourceNote: null,
      flyerId,
      flyerPage: flyerId ? (record.flyerPage ?? null) : null,
    };
    try {
      const saved = await this.deals.upsertCollected(input, {
        sourceId: source._id,
        sourceName: source.name,
        syncRunId,
        externalId: record.externalId,
        observedAt: new Date(record.observedAt),
        publish: source.publishWithoutReview && TRUSTED_FEED_METHODS.includes(source.collectionMethod),
      });
      return { result: { index, externalId: record.externalId, outcome: saved.outcome, dealId: saved.dealId }, superseded: saved.superseded };
    } catch (error) {
      const reasons = errorReasons(error);
      if (!reasons) throw error;
      return { result: { index, externalId: record.externalId, outcome: 'rejected', reasons }, superseded: 0 };
    }
  }

  /** The catalogue product of a listing, or the matcher's findings when a person must decide. */
  private async matchProduct(source: SourceRecord, record: CollectedRecord): Promise<ProductMatch | { preview: MatchPreview } | { rejected: Reason[] }> {
    const listingKey = listingKeyOf(record.product);
    const link = await this.listings.findLink(source._id, listingKey);
    if (link?.ignored) return { rejected: [{ path: 'product', message: 'A reviewer set this listing aside (not a product DealsHub lists)' }] };
    if (link?.productId) {
      const linked = await this.liveProduct(link.productId);
      if (linked) return { product: linked, method: link.method };
    }

    const barcode = record.product.barcode ? normalizeBarcode(record.product.barcode) : null;
    if (barcode && !barcode.ok) return { rejected: [{ path: 'product.barcode', message: barcode.message }] };
    if (barcode?.ok) {
      const [byBarcode] = await this.products.findByGtins([barcode.gtin]);
      const product = byBarcode ? await this.liveProduct(byBarcode._id) : null;
      if (product) {
        await this.listings.saveLink({ sourceId: source._id, listingKey, productId: product._id, ignored: false, method: 'barcode', createdBy: null });
        return { product, method: 'barcode' };
      }
    }

    const preview = await this.matcher.preview({
      name: record.product.name,
      brand: record.product.brand ?? null,
      size: record.product.size ?? null,
      barcode: record.product.barcode ?? null,
    });
    const exact = preview.matches.find((candidate) => candidate.comparison.verdict === 'exact');
    if (preview.decision === 'matched' && exact && isLive(exact.product)) {
      await this.listings.saveLink({ sourceId: source._id, listingKey, productId: exact.product._id, ignored: false, method: 'exact_match', createdBy: null });
      return { product: exact.product, method: 'exact_match' };
    }
    return { preview };
  }

  /** A product that can take offers; a merged product resolves to the one kept. */
  private async liveProduct(id: Types.ObjectId): Promise<ProductRecord | null> {
    let product = await this.products.findById(id);
    for (let hops = 0; product?.mergedIntoId && hops < 3; hops += 1) product = await this.products.findById(product.mergedIntoId);
    return isLive(product) ? product : null;
  }

  private async resolvePlace(
    retailer: RetailerRecord,
    record: Pick<CollectedRecord, 'scope' | 'externalStoreId' | 'cityCode' | 'regionCode'>,
  ): Promise<{ storeId: string | null; cityId: string | null; regionId: string | null } | { rejected: Reason[] }> {
    switch (record.scope) {
      case 'store': {
        if (!record.externalStoreId) return { rejected: [{ path: 'externalStoreId', message: 'Store offers need the store id' }] };
        const store = await this.stores.findByRetailerAndExternalId(retailer._id, record.externalStoreId);
        if (!store) {
          return {
            rejected: [
              {
                path: 'externalStoreId',
                message: `No ${retailer.name} store has the store id "${record.externalStoreId}": enter it on the store in the admin`,
              },
            ],
          };
        }
        if (store.archivedAt) return { rejected: [{ path: 'externalStoreId', message: `The store "${store.name}" is archived` }] };
        return { storeId: store._id.toString(), cityId: null, regionId: null };
      }
      case 'city': {
        const city = record.cityCode ? await this.cities.findByCode(record.cityCode.toUpperCase()) : null;
        if (!city || !city.countryId.equals(retailer.countryId)) return { rejected: [{ path: 'cityCode', message: 'Unknown city code for this retailer\'s country' }] };
        return { storeId: null, cityId: city._id.toString(), regionId: null };
      }
      case 'region': {
        const region = record.regionCode ? await this.regions.findByIsoCode(record.regionCode.toUpperCase()) : null;
        if (!region || !region.countryId.equals(retailer.countryId)) return { rejected: [{ path: 'regionCode', message: 'Unknown province or state code for this retailer\'s country' }] };
        return { storeId: null, cityId: null, regionId: region._id.toString() };
      }
      case 'national':
        return { storeId: null, cityId: null, regionId: null };
    }
  }

  private async hold(source: SourceRecord, retailer: RetailerRecord, syncRunId: Types.ObjectId, record: CollectedRecord, preview: MatchPreview, now: Date): Promise<ListingReviewRecord> {
    const candidates = preview.matches
      .filter((match) => match.comparison.verdict !== 'different')
      .slice(0, 5)
      .map((match) => ({
        productId: match.product._id,
        verdict: match.comparison.verdict as 'exact' | 'probable' | 'alternative',
        score: Math.max(0, Math.min(1, match.comparison.score)),
        reasons: match.comparison.reasons.slice(0, 10),
        differences: match.comparison.differences.slice(0, 10),
      }));
    return this.listings.hold({
      sourceId: source._id,
      retailerId: retailer._id,
      listingKey: listingKeyOf(record.product),
      externalProductId: record.product.externalProductId ?? null,
      listing: {
        name: record.product.name,
        brand: record.product.brand ?? null,
        size: record.product.size ?? null,
        barcode: record.product.barcode ?? null,
        url: record.url,
      },
      decision: candidates.length > 0 ? 'needs_review' : 'no_match',
      candidates,
      offer: { externalId: record.externalId, syncRunId, record: JSON.parse(JSON.stringify(record)) as Record<string, unknown>, receivedAt: now },
    });
  }

  // ================================================================ listing review decisions

  /**
   * A reviewer's decision on a held listing: link it to a product, create a product from it, or set
   * it aside. Linked listings release their held offers as deals (they go to review as usual).
   */
  async resolveListing(
    id: string,
    input: {
      decision: 'link' | 'create' | 'ignore';
      productId?: string | undefined;
      product?: { name: string; brand: string | null; size: string | null; categoryId: string } | undefined;
      note?: string | null | undefined;
    },
    actor: ActorContext,
    canCreateProducts: boolean,
  ): Promise<{ status: string; productId: string | null; released: Record<RecordOutcome, number> }> {
    const review = await this.listings.findById(id);
    if (!review) throw AppError.notFound('Listing review not found');
    if (review.status !== 'pending') throw AppError.conflict('This listing has already been decided.');
    const source = await this.sources.findById(review.sourceId);
    const retailer = source ? await this.retailers.findById(source.retailerId) : null;
    if (!source || !retailer) throw AppError.conflict('The source of this listing no longer exists.');
    const userId = actor.userId ? new Types.ObjectId(actor.userId) : null;

    let product: ProductRecord | null = null;
    if (input.decision === 'link') {
      product = input.productId && Types.ObjectId.isValid(input.productId) ? await this.liveProduct(new Types.ObjectId(input.productId)) : null;
      if (!product) throw AppError.invalidField('body.productId', 'Choose an active catalogue product');
    } else if (input.decision === 'create') {
      if (!canCreateProducts) throw AppError.forbidden('Creating products needs the product write permission.');
      if (!input.product) throw AppError.invalidField('body.product', 'Describe the new product');
      const created = await this.catalogue.create(
        {
          name: input.product.name,
          brand: input.product.brand,
          categoryId: input.product.categoryId,
          soldBy: input.product.size ? 'package' : 'each',
          size: input.product.size,
          barcodes: review.listing.barcode && normalizeBarcode(review.listing.barcode).ok ? [review.listing.barcode] : [],
          countryCodes: [retailer.countryCode],
          attributes: {},
          enabled: true,
        },
        actor,
      );
      product = await this.products.findById(created.id);
    }

    const status = input.decision === 'link' ? 'linked' : input.decision === 'create' ? 'created' : 'ignored';
    const now = this.clock();
    const resolved = await this.listings.resolve(review._id, {
      status,
      resolvedProductId: product?._id ?? null,
      resolvedBy: userId,
      resolvedAt: now,
      resolutionNote: input.note ?? null,
    });
    if (!resolved) throw AppError.conflict('Someone decided this listing a moment ago. Reload to see the decision.');
    await this.listings.saveLink({
      sourceId: source._id,
      listingKey: review.listingKey,
      productId: product?._id ?? null,
      ignored: input.decision === 'ignore',
      method: 'reviewer',
      createdBy: userId,
    });

    const released: Record<RecordOutcome, number> = { created: 0, reverified: 0, unchanged: 0, held: 0, rejected: 0 };
    if (product) {
      for (const [index, held] of review.heldOffers.entries()) {
        const parsed = collectedRecordSchema.safeParse(held.record);
        if (!parsed.success) {
          released.rejected += 1;
          continue;
        }
        const { result } = await this.applyOffer(source, retailer, held.syncRunId, index, parsed.data, { product, method: 'reviewer' });
        released[result.outcome] += 1;
      }
    }

    await this.audit.record(actor, {
      action: input.decision === 'link' ? 'listing_review.linked' : input.decision === 'create' ? 'listing_review.product_created' : 'listing_review.ignored',
      entityType: 'listing_review',
      entityId: review._id,
      previous: { name: review.listing.name, status: review.status },
      next: { name: review.listing.name, status, productId: product?._id.toString() ?? null, product: product ? productDisplayName(product) : null, released },
    });
    return { status, productId: product?._id.toString() ?? null, released };
  }
}

export const ingestionService = new IngestionService();
