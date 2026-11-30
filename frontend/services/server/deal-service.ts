import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isValidLocationSlugs } from "@/features/location/location-cookie";
import { ApiError } from "@/lib/api/http";
import type { Deal, DealFacets, PriceHistory, ProductOffers, SearchResult } from "@/types/deals";
import type { Paginated, PaginationMeta } from "@/types/store";
import { apiGet, apiGetPage } from "./api-client";

/**
 * Public deal data for city pages. Cached for a minute and tagged: staff actions call
 * `updateTag(DEALS_CACHE_TAG)` so changes show on the next request; deals that expire on their own
 * drop out within the cache lifetime (the API never returns an ended offer).
 */
export const DEALS_CACHE_TAG = "deals";
export const DEALS_PAGE_SIZE = 24;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 400);
}

function emptyPage(pageSize: number): PaginationMeta {
  return { page: 1, pageSize, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false };
}

export interface DealListParams {
  category?: string;
  retailer?: string;
  store?: string;
  brand?: string;
  minDiscount?: number;
  maxPrice?: string;
  expiresWithin?: string;
  dealType?: string;
  timing?: "current" | "upcoming";
  /** Offers taken from one flyer (its slug). */
  flyer?: string;
  q?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}

export async function getDeals(country: string, region: string, city: string, params: DealListParams = {}): Promise<Paginated<Deal> | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(DEALS_CACHE_TAG);
  const pageSize = params.pageSize ?? DEALS_PAGE_SIZE;
  if (!isValidLocationSlugs(country, region, city)) return { items: [], meta: emptyPage(pageSize) };
  try {
    const { data, meta } = await apiGetPage<Deal[], PaginationMeta>("/deals", { country, region, city, ...params, pageSize });
    return { items: data, meta: meta ?? emptyPage(pageSize) };
  } catch (error) {
    // An unknown filter value (e.g. a retailer that was hidden) is answered with null: the page says so.
    if (isUnavailable(error)) return null;
    throw error;
  }
}

export async function getDealFacets(country: string, region: string, city: string): Promise<DealFacets> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(DEALS_CACHE_TAG);
  const empty: DealFacets = { retailers: [], categories: [], brands: [], stores: [] };
  if (!isValidLocationSlugs(country, region, city)) return empty;
  try {
    return await apiGet<DealFacets>("/deals/facets", { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return empty;
    throw error;
  }
}

export type DealCollectionName = "featured" | "recent" | "top-discounts" | "expiring-soon";

export async function getDealCollection(country: string, region: string, city: string, name: DealCollectionName): Promise<Deal[]> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(DEALS_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city)) return [];
  try {
    return await apiGet<Deal[]>(`/deals/collections/${name}`, { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return [];
    throw error;
  }
}

export async function getProductOffers(country: string, region: string, city: string, productSlug: string): Promise<ProductOffers | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(DEALS_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || !SLUG.test(productSlug)) return null;
  try {
    return await apiGet<ProductOffers>(`/products/${productSlug}/offers`, { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

export async function getPriceHistory(country: string, region: string, city: string, productSlug: string): Promise<PriceHistory | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(DEALS_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || !SLUG.test(productSlug)) return null;
  try {
    return await apiGet<PriceHistory>(`/products/${productSlug}/price-history`, { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

export async function searchCatalogue(
  country: string,
  region: string,
  city: string,
  q: string,
  page = 1,
): Promise<{ result: SearchResult; meta: PaginationMeta } | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(DEALS_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || !q.trim()) return null;
  try {
    const { data, meta } = await apiGetPage<SearchResult, PaginationMeta>("/search", { country, region, city, q: q.slice(0, 100), page, pageSize: 20 });
    return { result: data, meta: meta ?? emptyPage(20) };
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}
