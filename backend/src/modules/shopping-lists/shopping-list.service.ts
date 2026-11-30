import { trusted, Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import type { CurrencyCode } from '../../utils/money';
import type { DealRecord } from '../deals/deal.model';
import { placeLabel } from '../deals/deal.dto';
import { type DealService, dealService } from '../deals/deal.service';
import { type LocationService, locationService } from '../locations/location.service';
import type { LocationContext } from '../locations/location.types';
import type { ProductSummaryDto } from '../products/product.dto';
import type { ProductRecord } from '../products/product.model';
import { type ProductRepository, productRepository } from '../products/product.repository';
import { type ProductService, productService } from '../products/product.service';
import { logoUrl } from '../retailers/retailer.dto';
import type { RetailerRecord } from '../retailers/retailer.model';
import { storePath } from '../stores/store.dto';
import type { StoreRecord } from '../stores/store.model';
import {
  type BasketItem,
  type BasketOffer,
  cheapestLines,
  type ItemUnit,
  type LinePrice,
  MAX_STORES_PER_PLAN,
  optimizeBasket,
} from './basket-optimizer';
import { MAX_ITEMS_PER_LIST, MAX_LISTS_PER_USER, type ShoppingListItem, ShoppingListModel, type ShoppingListRecord } from './shopping-list.model';

export interface ShoppingListSummaryDto {
  id: string;
  name: string;
  itemCount: number;
  purchasedCount: number;
  city: { id: string; name: string; path: string } | null;
  updatedAt: string;
}

/** The offer an item is priced with: enough to show the price, where it applies and how fresh it is. */
export interface PricedOfferDto {
  dealId: string;
  retailer: { id: string; name: string; logoUrl: string | null };
  placeLabel: string;
  store: { id: string; name: string; path: string } | null;
  promotionType: string;
  priceUnit: ItemUnit;
  salePriceMinor: number;
  regularPriceMinor: number | null;
  multiBuyQuantity: number | null;
  title: string | null;
  conditions: string | null;
  expiresAt: string | null;
  /** The last day as printed (calendar date in the offer's time zone). */
  expiryDate: string | null;
  lastVerifiedAt: string | null;
}

export interface ShoppingListItemDto {
  id: string;
  kind: 'product' | 'custom';
  productId: string | null;
  /** The catalogue product in the list's city; null for custom items and products no longer sold there. */
  product: ProductSummaryDto | null;
  name: string;
  quantity: number;
  unit: string | null;
  notes: string | null;
  preferredBrand: string | null;
  purchased: boolean;
  addedAt: string;
  /** The cheapest current price for the quantity (any store), or null. */
  cheapest: { costMinor: number; regularCostMinor: number | null; offer: PricedOfferDto } | null;
}

export interface ShoppingListDto extends ShoppingListSummaryDto {
  currencyCode: CurrencyCode | null;
  items: ShoppingListItemDto[];
  /** spec 16.3, over the items still to buy. An estimate is incomplete when an item has no price. */
  summary: {
    totalItems: number;
    purchased: number;
    remaining: number;
    pricedRemaining: number;
    estimatedTotalMinor: number;
    savingsMinor: number;
    complete: boolean;
    unpricedItemIds: string[];
  };
}

export interface BasketDto {
  listId: string;
  currencyCode: CurrencyCode;
  city: { id: string; name: string; path: string };
  /** The items still to buy. */
  items: { id: string; name: string; quantity: number; unit: string | null; kind: 'product' | 'custom' }[];
  options: { maxStores: number; preferredStoreIds: string[]; minCoveragePercent: number };
  storeBaskets: {
    stores: { id: string; name: string; path: string }[];
    retailer: { id: string; name: string; logoUrl: string | null };
    lines: { itemId: string; costMinor: number; regularCostMinor: number | null; offer: PricedOfferDto }[];
    missingItemIds: string[];
    totalMinor: number;
    savingsMinor: number;
    complete: boolean;
  }[];
  plan: {
    /** Indices into storeBaskets. */
    storeBasketIndices: number[];
    lines: { itemId: string; storeBasketIndex: number; costMinor: number; regularCostMinor: number | null; offer: PricedOfferDto }[];
    missingItemIds: string[];
    totalMinor: number;
    savingsMinor: number;
    complete: boolean;
    coveragePercent: number;
  } | null;
  tradeOffs: { stores: number; totalMinor: number; coveragePercent: number; complete: boolean }[];
  belowMinimumCoverage: boolean;
  /** Choices for "preferred stores": every store that prices at least one item. */
  storeChoices: { id: string; name: string; retailerName: string }[];
}

export interface ItemInput {
  productId?: string | null | undefined;
  customName?: string | null | undefined;
  quantity?: number | undefined;
  unit?: string | null | undefined;
  notes?: string | null | undefined;
  preferredBrand?: string | null | undefined;
  purchased?: boolean | undefined;
}

function toObjectId(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

function cityPath(location: LocationContext): string {
  return `/${location.country.slug}/${location.region.slug}/${location.city.slug}`;
}

/** The units a catalogue product can be listed in. */
function allowedUnits(product: Pick<ProductRecord, 'soldBy'>): ItemUnit[] {
  return product.soldBy === 'weight' ? ['kg', 'lb'] : ['item'];
}

interface PricingContext {
  location: LocationContext;
  products: Map<string, { summary: ProductSummaryDto; record: ProductRecord }>;
  deals: DealRecord[];
  stores: StoreRecord[];
  retailers: Map<string, RetailerRecord>;
}

/** Shopping lists (spec 16) and the cheapest basket (spec 17). Every list belongs to one user. */
export class ShoppingListService {
  constructor(
    private readonly products: ProductRepository = productRepository,
    private readonly catalogue: ProductService = productService,
    private readonly deals: DealService = dealService,
    private readonly locations: LocationService = locationService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async list(userId: string): Promise<ShoppingListSummaryDto[]> {
    const rows = await ShoppingListModel.find({ userId: toObjectId(userId) }).sort({ updatedAt: -1 }).lean<ShoppingListRecord[]>().exec();
    const result: ShoppingListSummaryDto[] = [];
    for (const row of rows) result.push(this.toSummary(row, await this.locations.contextForCity(row.cityId.toString())));
    return result;
  }

  async create(userId: string, name: string, location: LocationContext): Promise<ShoppingListDto> {
    const user = toObjectId(userId);
    if ((await ShoppingListModel.countDocuments({ userId: user })) >= MAX_LISTS_PER_USER) {
      throw AppError.conflict(`You can have up to ${MAX_LISTS_PER_USER} lists. Delete one first.`);
    }
    const created = await ShoppingListModel.create({ userId: user, name, countryId: toObjectId(location.country.id), cityId: toObjectId(location.city.id), items: [] });
    return this.get(userId, created._id.toString());
  }

  async get(userId: string, id: string): Promise<ShoppingListDto> {
    const row = await this.findOwned(userId, id);
    const location = await this.locations.contextForCity(row.cityId.toString());
    const context = location ? await this.pricingContext(location, row.items) : null;
    return this.toDto(row, context);
  }

  async update(userId: string, id: string, input: { name?: string | undefined; location?: LocationContext | undefined }): Promise<ShoppingListDto> {
    const row = await this.findOwned(userId, id);
    const set: Partial<ShoppingListRecord> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.location) {
      if (input.location.country.id !== row.countryId.toString() && row.items.some((item) => item.productId)) {
        throw AppError.invalidField('body.city', 'A list with catalogue products stays in its country. Choose a city in the same country.');
      }
      set.countryId = toObjectId(input.location.country.id);
      set.cityId = toObjectId(input.location.city.id);
    }
    await ShoppingListModel.updateOne({ _id: row._id }, { $set: set }).exec();
    return this.get(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    const row = await this.findOwned(userId, id);
    await ShoppingListModel.deleteOne({ _id: row._id }).exec();
  }

  /** Adds a catalogue product (merged into a matching unpurchased line) or a custom item. */
  async addItem(userId: string, id: string, input: ItemInput): Promise<ShoppingListDto> {
    const row = await this.findOwned(userId, id);
    const now = this.clock();
    if (input.productId) {
      const product = await this.products.findById(input.productId);
      const location = await this.locations.contextForCity(row.cityId.toString());
      if (!product || product.mergedIntoId || product.archivedAt || (location && !product.countryCodes.includes(location.country.code))) {
        throw AppError.invalidField('body.productId', 'Choose a product sold in this list\'s country');
      }
      const unit = this.catalogueUnit(product, input.unit);
      const quantity = this.quantity(input.quantity ?? 1, unit);
      const same = row.items.find((item) => !item.purchased && item.productId?.equals(product._id) && item.unit === unit);
      if (same) {
        const total = Math.round((same.quantity + quantity) * 1000) / 1000;
        if (total > 999) throw AppError.invalidField('body.quantity', 'Use a quantity up to 999');
        await ShoppingListModel.updateOne({ _id: row._id, 'items._id': same._id }, { $set: { 'items.$.quantity': total } }).exec();
        return this.get(userId, id);
      }
      await this.push(row, {
        productId: product._id,
        customName: null,
        quantity,
        unit,
        notes: input.notes ?? null,
        preferredBrand: input.preferredBrand ?? null,
        purchased: false,
        addedAt: now,
      });
    } else {
      if (!input.customName) throw AppError.invalidField('body.customName', 'Name the item, or choose a catalogue product');
      await this.push(row, {
        productId: null,
        customName: input.customName,
        quantity: this.quantity(input.quantity ?? 1, null),
        unit: input.unit ?? null,
        notes: input.notes ?? null,
        preferredBrand: input.preferredBrand ?? null,
        purchased: false,
        addedAt: now,
      });
    }
    return this.get(userId, id);
  }

  async updateItem(userId: string, id: string, itemId: string, input: ItemInput): Promise<ShoppingListDto> {
    const row = await this.findOwned(userId, id);
    const item = row.items.find((candidate) => candidate._id.equals(itemId));
    if (!item) throw AppError.notFound('Item not found');
    const set: Record<string, unknown> = {};
    let unit = item.unit;
    if (input.unit !== undefined) {
      if (item.productId) {
        const product = await this.products.findById(item.productId);
        unit = product ? this.catalogueUnit(product, input.unit) : item.unit;
      } else unit = input.unit;
      set['items.$.unit'] = unit;
    }
    if (input.quantity !== undefined || input.unit !== undefined) {
      set['items.$.quantity'] = this.quantity(input.quantity ?? item.quantity, item.productId ? (unit as ItemUnit) : null);
    }
    if (input.customName !== undefined) {
      if (item.productId) throw AppError.invalidField('body.customName', 'Catalogue products keep their name');
      if (!input.customName) throw AppError.invalidField('body.customName', 'Name the item');
      set['items.$.customName'] = input.customName;
    }
    if (input.notes !== undefined) set['items.$.notes'] = input.notes;
    if (input.preferredBrand !== undefined) set['items.$.preferredBrand'] = input.preferredBrand;
    if (input.purchased !== undefined) set['items.$.purchased'] = input.purchased;
    if (Object.keys(set).length > 0) {
      await ShoppingListModel.updateOne({ _id: row._id, 'items._id': item._id }, { $set: set }).exec();
    }
    return this.get(userId, id);
  }

  async removeItem(userId: string, id: string, itemId: string): Promise<ShoppingListDto> {
    const row = await this.findOwned(userId, id);
    if (!row.items.some((item) => item._id.equals(itemId))) throw AppError.notFound('Item not found');
    await ShoppingListModel.updateOne({ _id: row._id }, { $pull: { items: { _id: toObjectId(itemId) } } }).exec();
    return this.get(userId, id);
  }

  /** The cheapest basket for the items still to buy (spec 17). */
  async basket(userId: string, id: string, options: { maxStores: number; preferredStoreIds: string[]; minCoveragePercent: number }): Promise<BasketDto> {
    const row = await this.findOwned(userId, id);
    const location = await this.locations.contextForCity(row.cityId.toString());
    if (!location) throw AppError.conflict("This list's city is not available any more. Choose another city for the list.");
    const remaining = row.items.filter((item) => !item.purchased);
    const context = await this.pricingContext(location, remaining);
    const items = this.basketItems(remaining, context);
    const maxStores = Math.max(1, Math.min(MAX_STORES_PER_PLAN, options.maxStores));
    const result = optimizeBasket(items, context.deals.map(toBasketOffer), context.stores.map((store) => ({ id: store._id.toString(), retailerId: store.retailerId.toString() })), {
      maxStores,
      preferredStoreIds: options.preferredStoreIds,
      minCoveragePercent: options.minCoveragePercent,
    });
    const dealsById = new Map(context.deals.map((deal) => [deal._id.toString(), deal]));
    const storesById = new Map(context.stores.map((store) => [store._id.toString(), store]));
    const offer = (dealId: string) => this.pricedOffer(dealsById.get(dealId)!, context);
    const line = (entry: LinePrice) => ({ itemId: entry.itemId, costMinor: entry.costMinor, regularCostMinor: entry.regularCostMinor, offer: offer(entry.dealId) });
    const storeRef = (storeId: string) => {
      const store = storesById.get(storeId)!;
      return { id: storeId, name: store.name, path: storePath(location.country.slug, location.region.slug, location.city.slug, store.slug) };
    };

    return {
      listId: row._id.toString(),
      currencyCode: location.country.currencyCode,
      city: { id: location.city.id, name: location.city.name, path: cityPath(location) },
      items: remaining.map((item) => ({ id: item._id.toString(), name: this.itemName(item, context), quantity: item.quantity, unit: item.unit, kind: item.productId ? 'product' : 'custom' })),
      options: { maxStores, preferredStoreIds: options.preferredStoreIds, minCoveragePercent: options.minCoveragePercent },
      storeBaskets: result.baskets.map((basket) => {
        const retailer = context.retailers.get(basket.retailerId);
        return {
          stores: basket.storeIds.map(storeRef),
          retailer: { id: basket.retailerId, name: retailer?.name ?? '', logoUrl: retailer ? logoUrl(retailer) : null },
          lines: basket.lines.map(line),
          missingItemIds: basket.missingItemIds,
          totalMinor: basket.totalMinor,
          savingsMinor: basket.savingsMinor,
          complete: basket.complete,
        };
      }),
      plan: result.plan
        ? {
            storeBasketIndices: result.plan.basketIndices,
            lines: result.plan.lines.map((entry) => ({ ...line(entry), storeBasketIndex: entry.basketIndex })),
            missingItemIds: result.plan.missingItemIds,
            totalMinor: result.plan.totalMinor,
            savingsMinor: result.plan.savingsMinor,
            complete: result.plan.complete,
            coveragePercent: result.plan.coveragePercent,
          }
        : null,
      tradeOffs: result.tradeOffs.map(({ stores, plan }) => ({ stores, totalMinor: plan.totalMinor, coveragePercent: plan.coveragePercent, complete: plan.complete })),
      belowMinimumCoverage: result.belowMinimumCoverage,
      storeChoices: result.baskets
        .flatMap((basket) => basket.storeIds.map((storeId) => ({ id: storeId, name: storesById.get(storeId)!.name, retailerName: context.retailers.get(basket.retailerId)?.name ?? '' })))
        .sort((a, b) => a.retailerName.localeCompare(b.retailerName) || a.name.localeCompare(b.name)),
    };
  }

  // ---------------------------------------------------------------- helpers

  private async findOwned(userId: string, id: string): Promise<ShoppingListRecord> {
    const row = Types.ObjectId.isValid(id)
      ? await ShoppingListModel.findOne({ _id: toObjectId(id), userId: toObjectId(userId) }).lean<ShoppingListRecord>().exec()
      : null;
    // Another user's list answers like a missing one.
    if (!row) throw AppError.notFound('Shopping list not found');
    return row;
  }

  private async push(row: ShoppingListRecord, item: Omit<ShoppingListItem, '_id'>): Promise<void> {
    const result = await ShoppingListModel.updateOne(
      { _id: row._id, [`items.${MAX_ITEMS_PER_LIST - 1}`]: trusted({ $exists: false }) },
      { $push: { items: item } },
    ).exec();
    if (result.modifiedCount === 0) throw AppError.conflict(`A list has at most ${MAX_ITEMS_PER_LIST} items.`);
  }

  private catalogueUnit(product: ProductRecord, unit: string | null | undefined): ItemUnit {
    const allowed = allowedUnits(product);
    if (!unit) return allowed[0]!;
    if (!allowed.includes(unit as ItemUnit)) {
      throw AppError.invalidField('body.unit', product.soldBy === 'weight' ? 'This product is sold by weight: use kg or lb' : 'This product is sold by the package or piece');
    }
    return unit as ItemUnit;
  }

  private quantity(value: number, unit: ItemUnit | null): number {
    if (!(value > 0) || value > 999) throw AppError.invalidField('body.quantity', 'Use a quantity between 1 and 999');
    if (unit === 'item' && !Number.isInteger(value)) throw AppError.invalidField('body.quantity', 'Use a whole number of packages or pieces');
    return Math.round(value * 1000) / 1000;
  }

  private async pricingContext(location: LocationContext, items: ShoppingListItem[]): Promise<PricingContext> {
    const productIds = [...new Map(items.filter((item) => item.productId).map((item) => [item.productId!.toString(), item.productId!])).values()];
    const [products, offers] = await Promise.all([this.catalogue.publicSummaries(location, productIds), this.deals.basketOffers(location, productIds)]);
    return { location, products, deals: offers.deals, stores: offers.stores, retailers: new Map(offers.retailers.map((retailer) => [retailer._id.toString(), retailer])) };
  }

  private basketItems(items: ShoppingListItem[], context: PricingContext): BasketItem[] {
    return items.map((item) => {
      const visible = item.productId && context.products.has(item.productId.toString());
      return {
        id: item._id.toString(),
        productId: visible ? item.productId!.toString() : null,
        name: this.itemName(item, context),
        quantity: item.quantity,
        unit: visible && (item.unit === 'item' || item.unit === 'kg' || item.unit === 'lb') ? item.unit : null,
      };
    });
  }

  private itemName(item: ShoppingListItem, context: PricingContext | null): string {
    if (!item.productId) return item.customName ?? 'Item';
    const product = context?.products.get(item.productId.toString());
    return product ? product.summary.displayName : 'Product no longer sold here';
  }

  private pricedOffer(deal: DealRecord, context: PricingContext): PricedOfferDto {
    const retailer = context.retailers.get(deal.retailerId.toString());
    const store = deal.storeId ? (context.stores.find((candidate) => candidate._id.equals(deal.storeId!)) ?? null) : null;
    const { location } = context;
    return {
      dealId: deal._id.toString(),
      retailer: { id: deal.retailerId.toString(), name: retailer?.name ?? '', logoUrl: retailer ? logoUrl(retailer) : null },
      placeLabel: retailer ? placeLabel(deal.scope, retailer, store, location) : '',
      store: store ? { id: store._id.toString(), name: store.name, path: storePath(location.country.slug, location.region.slug, location.city.slug, store.slug) } : null,
      promotionType: deal.promotionType,
      priceUnit: deal.priceUnit,
      salePriceMinor: deal.salePriceMinor,
      regularPriceMinor: deal.regularPriceMinor,
      multiBuyQuantity: deal.multiBuyQuantity,
      title: deal.title,
      conditions: deal.conditions,
      expiresAt: deal.expiresAt?.toISOString() ?? null,
      expiryDate: deal.expiryDate,
      lastVerifiedAt: deal.lastVerifiedAt?.toISOString() ?? null,
    };
  }

  private toSummary(row: ShoppingListRecord, location: LocationContext | null): ShoppingListSummaryDto {
    return {
      id: row._id.toString(),
      name: row.name,
      itemCount: row.items.length,
      purchasedCount: row.items.filter((item) => item.purchased).length,
      city: location ? { id: location.city.id, name: location.city.name, path: cityPath(location) } : null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDto(row: ShoppingListRecord, context: PricingContext | null): ShoppingListDto {
    const remaining = row.items.filter((item) => !item.purchased);
    const lines = context ? cheapestLines(this.basketItems(row.items, context), context.deals.map(toBasketOffer)) : new Map<string, LinePrice>();
    const dealsById = new Map((context?.deals ?? []).map((deal) => [deal._id.toString(), deal]));
    const pricedRemaining = remaining.filter((item) => lines.has(item._id.toString()));
    return {
      ...this.toSummary(row, context?.location ?? null),
      currencyCode: context?.location.country.currencyCode ?? null,
      items: row.items.map((item) => {
        const line = lines.get(item._id.toString());
        return {
          id: item._id.toString(),
          kind: item.productId ? 'product' : 'custom',
          productId: item.productId?.toString() ?? null,
          product: item.productId ? (context?.products.get(item.productId.toString())?.summary ?? null) : null,
          name: this.itemName(item, context),
          quantity: item.quantity,
          unit: item.unit,
          notes: item.notes,
          preferredBrand: item.preferredBrand,
          purchased: item.purchased,
          addedAt: item.addedAt.toISOString(),
          cheapest: line && context ? { costMinor: line.costMinor, regularCostMinor: line.regularCostMinor, offer: this.pricedOffer(dealsById.get(line.dealId)!, context) } : null,
        };
      }),
      summary: {
        totalItems: row.items.length,
        purchased: row.items.length - remaining.length,
        remaining: remaining.length,
        pricedRemaining: pricedRemaining.length,
        estimatedTotalMinor: pricedRemaining.reduce((sum, item) => sum + lines.get(item._id.toString())!.costMinor, 0),
        savingsMinor: pricedRemaining.reduce((sum, item) => {
          const line = lines.get(item._id.toString())!;
          return sum + (line.regularCostMinor !== null && line.regularCostMinor > line.costMinor ? line.regularCostMinor - line.costMinor : 0);
        }, 0),
        complete: pricedRemaining.length === remaining.length,
        unpricedItemIds: remaining.filter((item) => !lines.has(item._id.toString())).map((item) => item._id.toString()),
      },
    };
  }
}

function toBasketOffer(deal: DealRecord): BasketOffer {
  return {
    dealId: deal._id.toString(),
    productId: deal.productId.toString(),
    retailerId: deal.retailerId.toString(),
    storeId: deal.storeId?.toString() ?? null,
    promotionType: deal.promotionType,
    priceUnit: deal.priceUnit,
    salePriceMinor: deal.salePriceMinor,
    multiBuyQuantity: deal.multiBuyQuantity,
    regularPriceMinor: deal.regularPriceMinor,
  };
}

export const shoppingListService = new ShoppingListService();
