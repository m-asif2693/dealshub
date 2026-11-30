import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isValidLocationSlugs } from "@/features/location/location-cookie";
import { ApiError } from "@/lib/api/http";
import type { Paginated, PaginationMeta, RetailerWithStoreCount, Store } from "@/types/store";
import { apiGet, apiGetPage } from "./api-client";

/**
 * Public store and retailer data for city pages. Cached for minutes and tagged, so admin changes
 * (Server Actions call `updateTag(STORES_CACHE_TAG)`) show up on the next request.
 */
export const STORES_CACHE_TAG = "stores";

export const STORES_PAGE_SIZE = 100;

function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 400);
}

const EMPTY_META: PaginationMeta = { page: 1, pageSize: STORES_PAGE_SIZE, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false };

export async function getStoresForCity(country: string, region: string, city: string, page = 1): Promise<Paginated<Store>> {
  "use cache";
  cacheLife("minutes");
  cacheTag(STORES_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city)) return { items: [], meta: EMPTY_META };
  try {
    const { data, meta } = await apiGetPage<Store[], PaginationMeta>("/stores", { country, region, city, page, pageSize: STORES_PAGE_SIZE });
    return { items: data, meta: meta ?? EMPTY_META };
  } catch (error) {
    if (isUnavailable(error)) return { items: [], meta: EMPTY_META };
    throw error;
  }
}

export async function getStore(country: string, region: string, city: string, storeSlug: string): Promise<Store | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(STORES_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(storeSlug)) return null;
  try {
    return await apiGet<Store>(`/stores/${storeSlug}`, { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

export async function getRetailersForCity(country: string, region: string, city: string): Promise<RetailerWithStoreCount[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(STORES_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city)) return [];
  try {
    return await apiGet<RetailerWithStoreCount[]>("/retailers", { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return [];
    throw error;
  }
}
