import type { Types } from 'mongoose';
import type { ProductRecord } from '../products/product.model';
import { dealDedupeKey } from './deal-rules';
import type { DealProductFacets, DealRecord } from './deal.model';
import { type DealRepository, dealRepository } from './deal.repository';

/**
 * How the catalogue keeps deals consistent. The product module calls these after its own writes;
 * they depend only on the deal repository (no import cycle with the product service).
 */

export function productFacets(product: ProductRecord): DealProductFacets {
  return {
    name: product.name,
    brand: product.brand,
    brandKey: product.identity.brandKey,
    categoryId: product.categoryId,
    subcategoryId: product.subcategoryId,
    soldBy: product.soldBy,
    countryCodes: [...product.countryCodes],
    searchTokens: [...product.searchTokens],
    visible: product.enabled && !product.archivedAt && !product.mergedIntoId,
  };
}

export function dedupeKeyOf(deal: DealRecord, productId: Types.ObjectId = deal.productId): string {
  return dealDedupeKey({
    productId: productId.toString(),
    retailerId: deal.retailerId.toString(),
    scope: deal.scope,
    storeId: deal.storeId ? deal.storeId.toString() : null,
    regionId: deal.regionId ? deal.regionId.toString() : null,
    cityIds: deal.cityIds.map(String),
    promotionType: deal.promotionType,
    salePriceMinor: deal.salePriceMinor,
    multiBuyQuantity: deal.multiBuyQuantity,
    priceUnit: deal.priceUnit,
    startDate: deal.startDate,
    expiryDate: deal.expiryDate,
  });
}

export class DealCatalogueSync {
  constructor(
    private readonly deals: DealRepository = dealRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** After a product changed (name, brand, category, visibility...): refresh its deals' copies. */
  async productChanged(product: ProductRecord): Promise<void> {
    await this.deals.syncProductFacets(product._id, productFacets(product));
  }

  /**
   * After a duplicate product was merged: its deals and price history now belong to the product
   * kept. A deal that becomes identical to one the kept product already has is rejected as a
   * duplicate (its history stays).
   */
  async productMerged(sourceId: Types.ObjectId, kept: ProductRecord): Promise<void> {
    const facets = productFacets(kept);
    for (const deal of await this.deals.findByProduct(sourceId)) {
      const key = deal.dedupeKey ? dedupeKeyOf(deal, kept._id) : null;
      const clash = key ? await this.deals.findByDedupeKey(key) : null;
      if (clash && !clash._id.equals(deal._id)) {
        const terminal = deal.status === 'expired' || deal.status === 'rejected';
        await this.deals.update(
          deal._id,
          { productId: kept._id, product: facets, dedupeKey: null, ...(terminal ? {} : { status: 'rejected' as const }) },
          terminal ? undefined : { status: 'rejected', at: this.clock(), by: null, note: 'Same offer as an existing deal of the product it was merged into' },
        );
        continue;
      }
      await this.deals.update(deal._id, { productId: kept._id, product: facets, dedupeKey: key });
    }
    await this.deals.repointObservations(sourceId, kept._id);
  }

  /** Category moves (see CategoryService.moveProducts): keep the deals' category copies in step. */
  async subcategoryMoved(subcategoryId: Types.ObjectId, newParentId: Types.ObjectId): Promise<void> {
    await this.deals.moveSubcategory(subcategoryId, newParentId);
  }

  async subcategoryPromoted(subcategoryId: Types.ObjectId): Promise<void> {
    await this.deals.promoteSubcategory(subcategoryId);
  }

  async categoryDemoted(categoryId: Types.ObjectId, parentId: Types.ObjectId): Promise<void> {
    await this.deals.demoteCategory(categoryId, parentId);
  }
}

export const dealCatalogueSync = new DealCatalogueSync();
