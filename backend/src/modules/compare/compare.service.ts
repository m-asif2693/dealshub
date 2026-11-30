import { AppError } from '../../utils/app-error';
import type { CurrencyCode } from '../../utils/money';
import type { DealDto } from '../deals/deal.dto';
import { type DealService, dealService } from '../deals/deal.service';
import type { LocationContext } from '../locations/location.types';
import { type ProductSizeDto, type ProductSummaryDto, toProductSizeDto } from '../products/product.dto';
import { type ProductRepository, productRepository } from '../products/product.repository';
import { type ProductService, productService } from '../products/product.service';

export const MAX_COMPARED_PRODUCTS = 4;

/** What unit prices of a product are expressed in; only equal groups are compared (spec 13). */
export type UnitGroup = '100 g' | '100 mL' | 'item';

export interface ComparedProductDto {
  product: ProductSummaryDto;
  size: ProductSizeDto | null;
  /** The first product chosen is the reference; the others are alternatives, not the same product. */
  role: 'reference' | 'alternative';
  bestOffer: DealDto | null;
  offerCount: number;
  /** null when the size is unknown or the product has no current offer. */
  unitGroup: UnitGroup | null;
  /** Lowest unit price among the compared products of the same unit group. */
  cheapestPerUnit: boolean;
}

export interface ComparisonDto {
  currencyCode: CurrencyCode;
  products: ComparedProductDto[];
  /** Requested products that are not sold here. */
  missingSlugs: string[];
}

/**
 * Side-by-side comparison of up to four products in a city (spec 13): each product's cheapest
 * current offer and its unit price. Unit prices are compared only between products measured the
 * same way (weight, volume or count); different units are never converted into each other.
 */
export class CompareService {
  constructor(
    private readonly products: ProductRepository = productRepository,
    private readonly catalogue: ProductService = productService,
    private readonly deals: DealService = dealService,
  ) {}

  async compare(location: LocationContext, slugs: string[]): Promise<ComparisonDto> {
    const unique = [...new Set(slugs)].slice(0, MAX_COMPARED_PRODUCTS);
    if (unique.length === 0) throw AppError.invalidField('query.products', 'Choose at least one product');
    const records = await Promise.all(unique.map((slug) => this.products.findBySlug(slug)));
    const ids = records.filter((record): record is NonNullable<typeof record> => !!record).map((record) => record._id);
    const [summaries, offers] = await Promise.all([this.catalogue.publicSummaries(location, ids), this.deals.bestOffers(location, ids)]);

    const compared: ComparedProductDto[] = [];
    const missingSlugs: string[] = [];
    for (const [index, slug] of unique.entries()) {
      const record = records[index];
      const found = record ? summaries.get(record._id.toString()) : undefined;
      if (!record || !found) {
        missingSlugs.push(slug);
        continue;
      }
      const offer = offers.get(record._id.toString());
      const unitPrice = offer?.offer.unitPrice ?? null;
      compared.push({
        product: found.summary,
        size: toProductSizeDto(found.record.size),
        role: compared.length === 0 ? 'reference' : 'alternative',
        bestOffer: offer?.offer ?? null,
        offerCount: offer?.offerCount ?? 0,
        unitGroup: unitPrice ? unitPrice.per : null,
        cheapestPerUnit: false,
      });
    }

    // Mark the lowest unit price within each unit group that has at least two priced products.
    const groups = new Map<UnitGroup, ComparedProductDto[]>();
    for (const entry of compared) if (entry.unitGroup) groups.set(entry.unitGroup, [...(groups.get(entry.unitGroup) ?? []), entry]);
    for (const entries of groups.values()) {
      if (entries.length < 2) continue;
      const lowest = Math.min(...entries.map((entry) => Number(entry.bestOffer!.unitPrice!.amount)));
      for (const entry of entries) entry.cheapestPerUnit = Number(entry.bestOffer!.unitPrice!.amount) === lowest;
    }
    return { currencyCode: location.country.currencyCode, products: compared, missingSlugs };
  }
}

export const compareService = new CompareService();
