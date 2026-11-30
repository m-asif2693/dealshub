import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isValidLocationSlugs } from "@/features/location/location-cookie";
import { ApiError } from "@/lib/api/http";
import type { Flyer, FlyerDetail, FlyerFacets, FlyerTiming } from "@/types/flyers";
import type { Paginated, PaginationMeta } from "@/types/store";
import { apiGet, apiGetPage } from "./api-client";

/**
 * Public weekly flyers for city pages. Cached for a minute and tagged: staff actions call
 * `updateTag(FLYERS_CACHE_TAG)`; flyers that end on their own move within the cache lifetime.
 */
export const FLYERS_CACHE_TAG = "flyers";
export const FLYERS_PAGE_SIZE = 48;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 400);
}

function emptyPage(pageSize: number): PaginationMeta {
  return { page: 1, pageSize, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false };
}

export interface FlyerListParams {
  retailer?: string;
  store?: string;
  week?: string;
  timing?: FlyerTiming;
  page?: number;
  pageSize?: number;
}

/** null when a filter value is unknown (e.g. a retailer that was hidden): the page says so. */
export async function getFlyers(country: string, region: string, city: string, params: FlyerListParams = {}): Promise<Paginated<Flyer> | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(FLYERS_CACHE_TAG);
  const pageSize = params.pageSize ?? FLYERS_PAGE_SIZE;
  if (!isValidLocationSlugs(country, region, city)) return { items: [], meta: emptyPage(pageSize) };
  try {
    const { data, meta } = await apiGetPage<Flyer[], PaginationMeta>("/flyers", { country, region, city, ...params, pageSize });
    return { items: data, meta: meta ?? emptyPage(pageSize) };
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

export async function getFlyerFacets(country: string, region: string, city: string): Promise<FlyerFacets> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(FLYERS_CACHE_TAG);
  const empty: FlyerFacets = { retailers: [], stores: [], weeks: [] };
  if (!isValidLocationSlugs(country, region, city)) return empty;
  try {
    return await apiGet<FlyerFacets>("/flyers/facets", { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return empty;
    throw error;
  }
}

export async function getFlyer(country: string, region: string, city: string, flyerSlug: string): Promise<FlyerDetail | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(FLYERS_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || !SLUG.test(flyerSlug) || flyerSlug.length > 160) return null;
  try {
    return await apiGet<FlyerDetail>(`/flyers/${flyerSlug}`, { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}
