import { Types } from 'mongoose';
import { buildPaginationMeta, type PaginationMeta } from '../../utils/pagination';
import { looksLikeBarcode } from '../catalogue/normalization/gtin';
import { foldText, tokenize } from '../catalogue/normalization/text';
import { categoryPath } from '../categories/category.dto';
import { type CategoryService, categoryService } from '../categories/category.service';
import type { DealDto } from '../deals/deal.dto';
import { type DealService, dealService } from '../deals/deal.service';
import type { LocationContext } from '../locations/location.types';
import type { ProductSummaryDto } from '../products/product.dto';
import { type ProductService, productService } from '../products/product.service';
import type { RetailerWithStoreCountDto } from '../retailers/retailer.dto';
import { type RetailerService, retailerService } from '../retailers/retailer.service';
import type { StoreDto } from '../stores/store.dto';
import { type StoreService, storeService } from '../stores/store.service';

/** Products considered per search; Atlas Search replaces this bounded ranking in production. */
const CANDIDATE_LIMIT = 100;

export interface SearchResultDto {
  query: string;
  products: { product: ProductSummaryDto; bestOffer: DealDto | null; offerCount: number }[];
  retailers: RetailerWithStoreCountDto[];
  stores: StoreDto[];
}

export interface SuggestionDto {
  type: 'product' | 'category';
  label: string;
  detail: string | null;
  path: string;
}

/** Words of a query, folded like the catalogue's search words. */
export function queryWords(q: string): string[] {
  return tokenize(foldText(q)).slice(0, 6);
}

/**
 * Relevance of a product for the query: exact word matches count most (3 each, prefix matches 1),
 * then having a current offer (2), then a name that starts with the query (1).
 */
export function relevance(product: ProductSummaryDto, words: string[], hasOffer: boolean): number {
  const tokens = tokenize(foldText([product.brand, product.name, product.size?.display].filter(Boolean).join(' ')));
  let score = 0;
  for (const word of words) {
    if (tokens.includes(word)) score += 3;
    else if (tokens.some((token) => token.startsWith(word))) score += 1;
  }
  if (hasOffer) score += 2;
  if (foldText(product.name).startsWith(words.join(' '))) score += 1;
  return score;
}

export class SearchService {
  constructor(
    private readonly products: ProductService = productService,
    private readonly deals: DealService = dealService,
    private readonly categories: CategoryService = categoryService,
    private readonly retailers: RetailerService = retailerService,
    private readonly stores: StoreService = storeService,
  ) {}

  /** Global search (spec 14): products with their cheapest current offer, plus matching retailers and stores. */
  async search(location: LocationContext, q: string, page: number, pageSize: number): Promise<{ result: SearchResultDto; meta: PaginationMeta }> {
    const words = queryWords(q);
    if (words.length === 0) {
      return { result: { query: q, products: [], retailers: [], stores: [] }, meta: buildPaginationMeta(page, pageSize, 0) };
    }

    const candidates = (await this.products.listPublic(location, { q, page: 1, pageSize: CANDIDATE_LIMIT, sort: 'name_asc' })).items;
    const offers = await this.deals.bestOffers(location, candidates.map((product) => new Types.ObjectId(product.id)));
    const ranked = candidates
      .map((product) => ({ product, score: relevance(product, words, offers.has(product.id)) }))
      .sort((a, b) => b.score - a.score || a.product.displayName.localeCompare(b.product.displayName));
    const pageItems = ranked.slice((page - 1) * pageSize, page * pageSize).map(({ product }) => ({
      product,
      bestOffer: offers.get(product.id)?.offer ?? null,
      offerCount: offers.get(product.id)?.offerCount ?? 0,
    }));

    // Retailers and stores by name (a barcode never names a store).
    const nameMatches = (name: string) => {
      const tokens = tokenize(foldText(name));
      return words.every((word) => tokens.some((token) => token.startsWith(word)));
    };
    let retailers: RetailerWithStoreCountDto[] = [];
    let stores: StoreDto[] = [];
    if (!looksLikeBarcode(q)) {
      [retailers, stores] = await Promise.all([
        this.retailers.listForCity(location).then((items) => items.filter((retailer) => nameMatches(retailer.name)).slice(0, 5)),
        this.stores
          .listForCity(location, { page: 1, pageSize: 100 })
          .then(({ items }) => items.filter((store) => nameMatches(store.name) || nameMatches(store.retailer.name)).slice(0, 5)),
      ]);
    }

    return {
      result: { query: q, products: pageItems, retailers, stores },
      meta: buildPaginationMeta(page, pageSize, ranked.length),
    };
  }

  /** Autocomplete (spec 14): products and categories whose words start with what was typed. */
  async suggest(location: LocationContext, q: string): Promise<SuggestionDto[]> {
    const words = queryWords(q);
    if (words.length === 0 || words.join('').length < 2) return [];
    const [products, visible] = await Promise.all([
      this.products.listPublic(location, { q, page: 1, pageSize: 6, sort: 'name_asc' }),
      this.categories.visibleCategories(location.country.code),
    ]);
    const visibleIds = new Set([...visible.topLevelIds, ...visible.subcategoryIds].map(String));
    const categories = [...visible.byId.values()]
      .filter((category) => visibleIds.has(category._id.toString()))
      .filter((category) => {
        const tokens = tokenize(foldText(category.name));
        return words.every((word) => tokens.some((token) => token.startsWith(word)));
      })
      .slice(0, 3)
      .map((category): SuggestionDto => ({ type: 'category', label: category.name, detail: 'Category', path: categoryPath(location, category.slug) }));
    return [
      ...products.items.map((product): SuggestionDto => ({
        type: 'product',
        label: product.displayName,
        detail: product.size?.display ?? null,
        path: product.path,
      })),
      ...categories,
    ];
  }
}

export const searchService = new SearchService();
