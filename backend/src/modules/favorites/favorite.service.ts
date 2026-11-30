import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import type { DealDto } from '../deals/deal.dto';
import { type DealService, dealService } from '../deals/deal.service';
import type { LocationContext } from '../locations/location.types';
import type { ProductSummaryDto } from '../products/product.dto';
import { productDisplayName } from '../products/product.dto';
import { type ProductRepository, productRepository } from '../products/product.repository';
import { type ProductService, productService } from '../products/product.service';
import { logoUrl } from '../retailers/retailer.dto';
import { type RetailerRepository, retailerRepository } from '../retailers/retailer.repository';
import { type CityRepository, cityRepository } from '../cities/city.repository';
import { storePath } from '../stores/store.dto';
import { type StoreRepository, storeRepository } from '../stores/store.repository';
import { FavoriteModel, type FavoriteRecord, type FavoriteType, MAX_FAVORITES_PER_TYPE } from './favorite.model';

export interface FavoriteProductDto {
  productId: string;
  savedAt: string;
  /** Always shown, even when the product is not sold here any more. */
  displayName: string;
  /** null when the product is not available in this location. */
  product: ProductSummaryDto | null;
  /** The cheapest current offer for everyone in this city (member prices excluded). */
  bestOffer: DealDto | null;
  offerCount: number;
}

export interface FavoriteStoreDto {
  storeId: string;
  savedAt: string;
  name: string;
  retailer: { name: string; slug: string; logoUrl: string | null };
  cityName: string | null;
  /** The store page, when the store is open on DealsHub in this city. */
  path: string | null;
  slug: string;
  available: boolean;
}

export interface FavoritesDto {
  products: FavoriteProductDto[];
  stores: FavoriteStoreDto[];
}

function toObjectId(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

/** Saved products and stores (spec 15.1, 15.2). Every read is limited to the signed-in user. */
export class FavoriteService {
  constructor(
    private readonly products: ProductRepository = productRepository,
    private readonly catalogue: ProductService = productService,
    private readonly deals: DealService = dealService,
    private readonly stores: StoreRepository = storeRepository,
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly cities: CityRepository = cityRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async ids(userId: string): Promise<{ productIds: string[]; storeIds: string[] }> {
    const rows = await FavoriteModel.find({ userId: toObjectId(userId) }).select({ type: 1, productId: 1, storeId: 1 }).lean<FavoriteRecord[]>().exec();
    return {
      productIds: rows.filter((row) => row.productId).map((row) => row.productId!.toString()),
      storeIds: rows.filter((row) => row.storeId).map((row) => row.storeId!.toString()),
    };
  }

  async list(userId: string, location: LocationContext): Promise<FavoritesDto> {
    const rows = await FavoriteModel.find({ userId: toObjectId(userId) }).sort({ createdAt: -1 }).lean<FavoriteRecord[]>().exec();
    const productRows = rows.filter((row): row is FavoriteRecord & { productId: Types.ObjectId } => row.type === 'product' && !!row.productId);
    const storeRows = rows.filter((row): row is FavoriteRecord & { storeId: Types.ObjectId } => row.type === 'store' && !!row.storeId);

    const productIds = productRows.map((row) => row.productId);
    const [records, summaries, offers] = await Promise.all([
      this.products.findByIds(productIds),
      this.catalogue.publicSummaries(location, productIds),
      this.deals.bestOffers(location, productIds),
    ]);
    const recordsById = new Map(records.map((record) => [record._id.toString(), record]));

    const storeRecords = await this.stores.findByIds(storeRows.map((row) => row.storeId));
    const storesById = new Map(storeRecords.map((store) => [store._id.toString(), store]));
    const [retailers, cities] = await Promise.all([
      this.retailers.findByIds([...new Set(storeRecords.map((store) => store.retailerId.toString()))].map(toObjectId)),
      this.cities.findByIds([...new Set(storeRecords.map((store) => store.cityId.toString()))].map(toObjectId)),
    ]);
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    const citiesById = new Map(cities.map((city) => [city._id.toString(), city]));

    return {
      products: productRows.map((row) => {
        const id = row.productId.toString();
        const offer = offers.get(id);
        const record = recordsById.get(id);
        return {
          productId: id,
          savedAt: row.createdAt.toISOString(),
          displayName: record ? productDisplayName(record) : 'Product no longer listed',
          product: summaries.get(id)?.summary ?? null,
          bestOffer: offer?.offer ?? null,
          offerCount: offer?.offerCount ?? 0,
        };
      }),
      stores: storeRows.map((row) => {
        const store = storesById.get(row.storeId.toString());
        const retailer = store ? retailersById.get(store.retailerId.toString()) : undefined;
        const available = !!store && !!retailer && store.enabled && !store.archivedAt && retailer.enabled && !retailer.archivedAt;
        const inCity = !!store && store.cityId.toString() === location.city.id;
        return {
          storeId: row.storeId.toString(),
          savedAt: row.createdAt.toISOString(),
          name: store?.name ?? 'Store no longer listed',
          slug: store?.slug ?? '',
          retailer: { name: retailer?.name ?? '', slug: retailer?.slug ?? '', logoUrl: retailer ? logoUrl(retailer) : null },
          cityName: store ? (citiesById.get(store.cityId.toString())?.name ?? null) : null,
          path: available && inCity ? storePath(location.country.slug, location.region.slug, location.city.slug, store!.slug) : null,
          available,
        };
      }),
    };
  }

  /** Saves a product or a store (saving it again changes nothing). */
  async add(userId: string, input: { type: FavoriteType; id: string }): Promise<{ saved: true }> {
    const user = toObjectId(userId);
    const targetId = toObjectId(input.id);
    if (input.type === 'product') {
      const product = await this.products.findById(targetId);
      if (!product || product.mergedIntoId || product.archivedAt) throw AppError.notFound('Product not found');
    } else {
      const store = await this.stores.findById(targetId);
      if (!store || store.archivedAt) throw AppError.notFound('Store not found');
    }
    const field = input.type === 'product' ? 'productId' : 'storeId';
    if (await FavoriteModel.exists({ userId: user, [field]: targetId })) return { saved: true };
    if ((await FavoriteModel.countDocuments({ userId: user, type: input.type })) >= MAX_FAVORITES_PER_TYPE) {
      throw AppError.conflict(`You can save up to ${MAX_FAVORITES_PER_TYPE} ${input.type}s.`);
    }
    try {
      await FavoriteModel.create({
        userId: user,
        type: input.type,
        productId: input.type === 'product' ? targetId : null,
        storeId: input.type === 'store' ? targetId : null,
        createdAt: this.clock(),
      });
    } catch (error) {
      // Saved twice at once: the first one wins.
      if ((error as { code?: unknown }).code !== 11000) throw error;
    }
    return { saved: true };
  }

  async remove(userId: string, input: { type: FavoriteType; id: string }): Promise<{ removed: boolean }> {
    const field = input.type === 'product' ? 'productId' : 'storeId';
    const result = await FavoriteModel.deleteOne({ userId: toObjectId(userId), type: input.type, [field]: toObjectId(input.id) }).exec();
    return { removed: result.deletedCount === 1 };
  }

}

export const favoriteService = new FavoriteService();
