import { Types } from 'mongoose';
import { logger } from '../../config/logger';
import { AppError } from '../../utils/app-error';
import { type CurrencyCode, MoneyError, toMinorUnits } from '../../utils/money';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import { comparablePriceMinor } from '../deals/deal-rules';
import type { DealDto } from '../deals/deal.dto';
import { type DealRepository, dealRepository } from '../deals/deal.repository';
import { type DealService, dealService } from '../deals/deal.service';
import { type LocationService, locationService } from '../locations/location.service';
import type { LocationContext } from '../locations/location.types';
import { productDisplayName, type ProductSummaryDto } from '../products/product.dto';
import { type ProductRepository, productRepository } from '../products/product.repository';
import { type ProductService, productService } from '../products/product.service';
import { evaluateTracking } from './price-tracking-rules';
import {
  MAX_TRACKINGS_PER_USER,
  PriceAlertModel,
  type PriceAlertReason,
  type PriceAlertRecord,
  PriceTrackingModel,
  type PriceTrackingRecord,
} from './price-tracking.model';

export interface PriceTrackingDto {
  id: string;
  productId: string;
  displayName: string;
  /** null when the product is no longer sold in this city. */
  product: ProductSummaryDto | null;
  city: { id: string; name: string; path: string } | null;
  currencyCode: CurrencyCode;
  comparedPer: 'item' | 'kg';
  targetPriceMinor: number | null;
  enabled: boolean;
  /** The cheapest current verified offer for everyone (member prices excluded). */
  bestOffer: DealDto | null;
  bestPriceMinor: number | null;
  lastSeenPriceMinor: number | null;
  createdAt: string;
}

export interface PriceAlertDto {
  id: string;
  trackingId: string;
  reason: PriceAlertReason;
  productName: string;
  productPath: string;
  retailerName: string;
  placeLabel: string;
  currencyCode: CurrencyCode;
  comparedPer: 'item' | 'kg';
  priceMinor: number;
  previousPriceMinor: number | null;
  differenceMinor: number | null;
  targetPriceMinor: number | null;
  sourceUrl: string | null;
  offerEndsAt: string | null;
  read: boolean;
  createdAt: string;
}

function toObjectId(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

function toAlertDto(alert: PriceAlertRecord): PriceAlertDto {
  return {
    id: alert._id.toString(),
    trackingId: alert.trackingId.toString(),
    reason: alert.reason,
    productName: alert.productName,
    productPath: alert.productPath,
    retailerName: alert.retailerName,
    placeLabel: alert.placeLabel,
    currencyCode: alert.currencyCode,
    comparedPer: alert.comparedPer,
    priceMinor: alert.priceMinor,
    previousPriceMinor: alert.previousPriceMinor,
    differenceMinor: alert.differenceMinor,
    targetPriceMinor: alert.targetPriceMinor,
    sourceUrl: alert.sourceUrl,
    offerEndsAt: alert.offerEndsAt?.toISOString() ?? null,
    read: !!alert.readAt,
    createdAt: alert.createdAt.toISOString(),
  };
}

/**
 * Price tracking (spec 15.3). Alerts come only from verified, live offers (never from unverified
 * changes); they are delivered as notifications in Phase 8.
 */
export class PriceTrackingService {
  constructor(
    private readonly deals: DealService = dealService,
    private readonly dealRecords: DealRepository = dealRepository,
    private readonly products: ProductRepository = productRepository,
    private readonly catalogue: ProductService = productService,
    private readonly locations: LocationService = locationService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async list(userId: string): Promise<{ items: PriceTrackingDto[]; unreadAlerts: number }> {
    const rows = await PriceTrackingModel.find({ userId: toObjectId(userId) }).sort({ createdAt: -1 }).lean<PriceTrackingRecord[]>().exec();
    const [items, unreadAlerts] = await Promise.all([this.toDtos(rows), PriceAlertModel.countDocuments({ userId: toObjectId(userId), readAt: null }).exec()]);
    return { items, unreadAlerts };
  }

  /** The user's tracking of a product in a city, if any (product page). */
  async find(userId: string, productId: string, location: LocationContext): Promise<PriceTrackingDto | null> {
    const row = await PriceTrackingModel.findOne({ userId: toObjectId(userId), productId: toObjectId(productId), cityId: toObjectId(location.city.id) })
      .lean<PriceTrackingRecord>()
      .exec();
    return row ? (await this.toDtos([row]))[0]! : null;
  }

  /** Starts tracking a product in a city (or updates its target), and evaluates it at once. */
  async track(userId: string, input: { productId: string; targetPrice?: string | null | undefined }, location: LocationContext): Promise<PriceTrackingDto> {
    const product = await this.products.findById(input.productId);
    if (!product || product.mergedIntoId || product.archivedAt || !product.countryCodes.includes(location.country.code)) {
      throw AppError.invalidField('body.productId', `This product is not sold in ${location.country.name}`);
    }
    const target = this.parseTarget(input.targetPrice, location.country.currencyCode);
    const user = toObjectId(userId);
    const key = { userId: user, productId: product._id, cityId: toObjectId(location.city.id) };
    const existing = await PriceTrackingModel.findOne(key).lean<PriceTrackingRecord>().exec();
    let row: PriceTrackingRecord;
    if (existing) {
      row = (await PriceTrackingModel.findByIdAndUpdate(
        existing._id,
        { $set: { targetPriceMinor: target, enabled: true, lastAlertPriceMinor: null } },
        { returnDocument: 'after' },
      )
        .lean<PriceTrackingRecord>()
        .exec())!;
    } else {
      if ((await PriceTrackingModel.countDocuments({ userId: user })) >= MAX_TRACKINGS_PER_USER) {
        throw AppError.conflict(`You can track up to ${MAX_TRACKINGS_PER_USER} prices. Stop tracking one first.`);
      }
      try {
        row = (await PriceTrackingModel.create({ ...key, currencyCode: location.country.currencyCode, targetPriceMinor: target })).toObject<PriceTrackingRecord>();
      } catch (error) {
        if ((error as { code?: unknown }).code !== 11000) throw error;
        row = (await PriceTrackingModel.findOne(key).lean<PriceTrackingRecord>().exec())!;
      }
    }
    await this.evaluateMany([row], location);
    return (await this.find(userId, product._id.toString(), location))!;
  }

  async update(userId: string, id: string, input: { targetPrice?: string | null | undefined; enabled?: boolean | undefined }): Promise<PriceTrackingDto> {
    const row = await this.findOwned(userId, id);
    const set: Partial<PriceTrackingRecord> = {};
    if (input.targetPrice !== undefined) {
      set.targetPriceMinor = this.parseTarget(input.targetPrice, row.currencyCode);
      set.lastAlertPriceMinor = null;
    }
    if (input.enabled !== undefined) set.enabled = input.enabled;
    const updated = (await PriceTrackingModel.findByIdAndUpdate(row._id, { $set: set }, { returnDocument: 'after' }).lean<PriceTrackingRecord>().exec())!;
    const location = await this.locations.contextForCity(updated.cityId.toString());
    if (location && updated.enabled) await this.evaluateMany([updated], location);
    const fresh = (await PriceTrackingModel.findById(row._id).lean<PriceTrackingRecord>().exec())!;
    return (await this.toDtos([fresh]))[0]!;
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.findOwned(userId, id);
    await PriceTrackingModel.deleteOne({ _id: row._id }).exec();
  }

  async alerts(userId: string, page: number, pageSize: number): Promise<{ items: PriceAlertDto[]; meta: PaginationMeta; unread: number }> {
    const user = toObjectId(userId);
    const { skip, limit } = toSkipLimit({ page, pageSize });
    const [rows, total, unread] = await Promise.all([
      PriceAlertModel.find({ userId: user }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean<PriceAlertRecord[]>().exec(),
      PriceAlertModel.countDocuments({ userId: user }).exec(),
      PriceAlertModel.countDocuments({ userId: user, readAt: null }).exec(),
    ]);
    return { items: rows.map(toAlertDto), meta: buildPaginationMeta(page, pageSize, total), unread };
  }

  async markAlertsRead(userId: string): Promise<{ updated: number }> {
    const result = await PriceAlertModel.updateMany({ userId: toObjectId(userId), readAt: null }, { $set: { readAt: this.clock() } }).exec();
    return { updated: result.modifiedCount };
  }

  /**
   * Evaluates every enabled tracking (worker job): one best-price query per city for all its
   * tracked products, then the rule for each tracking.
   */
  async evaluateAll(): Promise<{ evaluated: number; alerts: number }> {
    const cityIds: Types.ObjectId[] = await PriceTrackingModel.distinct('cityId', { enabled: true }).exec();
    let evaluated = 0;
    let alerts = 0;
    for (const cityId of cityIds) {
      const location = await this.locations.contextForCity(cityId.toString());
      if (!location) continue;
      const cursor = PriceTrackingModel.find({ enabled: true, cityId }).lean<PriceTrackingRecord[]>().cursor({ batchSize: 200 });
      let batch: PriceTrackingRecord[] = [];
      for await (const row of cursor as AsyncIterable<PriceTrackingRecord>) {
        batch.push(row);
        if (batch.length === 200) {
          alerts += await this.evaluateMany(batch, location);
          evaluated += batch.length;
          batch = [];
        }
      }
      if (batch.length > 0) {
        alerts += await this.evaluateMany(batch, location);
        evaluated += batch.length;
      }
    }
    return { evaluated, alerts };
  }

  // ---------------------------------------------------------------- helpers

  private parseTarget(value: string | null | undefined, currencyCode: CurrencyCode): number | null {
    if (value === undefined || value === null || value.trim() === '') return null;
    try {
      const minor = toMinorUnits(value.trim(), currencyCode);
      if (minor <= 0) throw new MoneyError('Enter a price above zero');
      return minor;
    } catch (error) {
      if (!(error instanceof MoneyError)) throw error;
      throw AppError.invalidField('body.targetPrice', 'Enter a price like 3.50');
    }
  }

  private async findOwned(userId: string, id: string): Promise<PriceTrackingRecord> {
    const row = Types.ObjectId.isValid(id)
      ? await PriceTrackingModel.findOne({ _id: toObjectId(id), userId: toObjectId(userId) }).lean<PriceTrackingRecord>().exec()
      : null;
    // Another user's tracking answers like a missing one.
    if (!row) throw AppError.notFound('Price tracking not found');
    return row;
  }

  /** Applies the tracking rule to trackings of one city; returns the number of alerts created. */
  private async evaluateMany(rows: PriceTrackingRecord[], location: LocationContext): Promise<number> {
    const offers = await this.deals.bestOffers(location, [...new Map(rows.map((row) => [row.productId.toString(), row.productId])).values()]);
    const now = this.clock();
    let created = 0;
    for (const row of rows) {
      const best = offers.get(row.productId.toString())?.offer ?? null;
      const bestPrice = best ? comparablePriceMinor(best.effectivePriceMinor, best.priceUnit) : null;
      const decision = evaluateTracking(row, bestPrice);
      if (decision.alert && best && bestPrice !== null) {
        try {
          const deal = await this.dealRecords.findById(best.id);
          await PriceAlertModel.create({
            userId: row.userId,
            trackingId: row._id,
            productId: row.productId,
            cityId: row.cityId,
            dealId: toObjectId(best.id),
            reason: decision.alert,
            currencyCode: row.currencyCode,
            comparedPer: best.priceUnit === 'item' ? 'item' : 'kg',
            priceMinor: bestPrice,
            previousPriceMinor: decision.previousPriceMinor,
            differenceMinor: decision.previousPriceMinor !== null ? decision.previousPriceMinor - bestPrice : null,
            targetPriceMinor: row.targetPriceMinor,
            productName: best.product.displayName,
            retailerName: best.retailer.name,
            placeLabel: best.placeLabel,
            sourceUrl: deal?.source.sourceUrl ?? null,
            productPath: best.product.path,
            offerEndsAt: best.expiresAt ? new Date(best.expiresAt) : null,
            readAt: null,
            createdAt: now,
          });
          created += 1;
        } catch (error) {
          logger.error({ err: error, trackingId: row._id.toString() }, 'Could not record a price alert');
          continue;
        }
      }
      await PriceTrackingModel.updateOne({ _id: row._id }, { $set: { ...decision.next, lastEvaluatedAt: now } }).exec();
    }
    return created;
  }

  private async toDtos(rows: PriceTrackingRecord[]): Promise<PriceTrackingDto[]> {
    if (rows.length === 0) return [];
    const products = new Map((await this.products.findByIds(rows.map((row) => row.productId))).map((product) => [product._id.toString(), product]));
    const byCity = new Map<string, PriceTrackingRecord[]>();
    for (const row of rows) byCity.set(row.cityId.toString(), [...(byCity.get(row.cityId.toString()) ?? []), row]);
    const dtos = new Map<string, PriceTrackingDto>();
    for (const [cityId, cityRows] of byCity) {
      const location = await this.locations.contextForCity(cityId);
      const productIds = cityRows.map((row) => row.productId);
      const [summaries, offers] = location
        ? await Promise.all([this.catalogue.publicSummaries(location, productIds), this.deals.bestOffers(location, productIds)])
        : [new Map(), new Map()];
      for (const row of cityRows) {
        const product = products.get(row.productId.toString());
        const best = offers.get(row.productId.toString())?.offer ?? null;
        dtos.set(row._id.toString(), {
          id: row._id.toString(),
          productId: row.productId.toString(),
          displayName: product ? productDisplayName(product) : 'Product no longer listed',
          product: summaries.get(row.productId.toString())?.summary ?? null,
          city: location ? { id: location.city.id, name: location.city.name, path: `/${location.country.slug}/${location.region.slug}/${location.city.slug}` } : null,
          currencyCode: row.currencyCode,
          comparedPer: product?.soldBy === 'weight' ? 'kg' : 'item',
          targetPriceMinor: row.targetPriceMinor,
          enabled: row.enabled,
          bestOffer: best,
          bestPriceMinor: best ? comparablePriceMinor(best.effectivePriceMinor, best.priceUnit) : null,
          lastSeenPriceMinor: row.lastSeenPriceMinor,
          createdAt: row.createdAt.toISOString(),
        });
      }
    }
    return rows.map((row) => dtos.get(row._id.toString())!);
  }
}

export const priceTrackingService = new PriceTrackingService();
