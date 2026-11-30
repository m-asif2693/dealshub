import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isValidLocationSlugs } from "@/features/location/location-cookie";
import { ApiError } from "@/lib/api/http";
import type { Basket, Comparison, FavoriteIds, Favorites, PriceAlert, PriceTracking, ShoppingList, ShoppingListSummary } from "@/types/shopper";
import type { Paginated, PaginationMeta } from "@/types/store";
import { apiGet } from "./api-client";
import { DEALS_CACHE_TAG } from "./deal-service";
import { authenticatedApi } from "./session";

/**
 * Shopper data. Per-user reads run as the signed-in user (never cached); the API scopes every
 * query to that user. Comparison data is public and cached with the deals.
 */

export interface CitySlugs {
  country: string;
  region: string;
  city: string;
}

async function orNull<T>(load: () => Promise<{ data: T }>): Promise<T | null> {
  try {
    return (await load()).data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}

export async function getAuthOptions(): Promise<{ googleEnabled: boolean; passwordResetEnabled: boolean }> {
  "use cache";
  cacheLife("minutes");
  try {
    return await apiGet<{ googleEnabled: boolean; passwordResetEnabled: boolean }>("/auth/options");
  } catch {
    return { googleEnabled: false, passwordResetEnabled: false };
  }
}

export async function getFavorites(location: CitySlugs): Promise<Favorites> {
  return (await authenticatedApi<Favorites>("/me/favorites", { query: { ...location } })).data;
}

export async function getFavoriteIds(): Promise<FavoriteIds> {
  return (await authenticatedApi<FavoriteIds>("/me/favorites/ids")).data;
}

export async function getPriceTrackings(): Promise<{ items: PriceTracking[]; unreadAlerts: number }> {
  const { data, meta } = await authenticatedApi<PriceTracking[], { unreadAlerts: number }>("/me/price-trackings");
  return { items: data, unreadAlerts: meta?.unreadAlerts ?? 0 };
}

export async function getTrackingFor(productId: string, location: CitySlugs): Promise<PriceTracking | null> {
  return (await authenticatedApi<PriceTracking | null>("/me/price-trackings/lookup", { query: { productId, ...location } })).data;
}

export async function getPriceAlerts(page = 1): Promise<Paginated<PriceAlert> & { unread: number }> {
  const { data, meta } = await authenticatedApi<PriceAlert[], PaginationMeta & { unread: number }>("/me/price-alerts", { query: { page, pageSize: 20 } });
  return {
    items: data,
    meta: meta ?? { page: 1, pageSize: 20, totalItems: data.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    unread: meta?.unread ?? 0,
  };
}

export async function getShoppingLists(): Promise<ShoppingListSummary[]> {
  return (await authenticatedApi<ShoppingListSummary[]>("/me/shopping-lists")).data;
}

export function getShoppingList(id: string): Promise<ShoppingList | null> {
  return orNull(() => authenticatedApi<ShoppingList>(`/me/shopping-lists/${encodeURIComponent(id)}`));
}

export function getBasket(id: string, options: { maxStores?: number; minCoverage?: number; preferredStores?: string[] }): Promise<Basket | null> {
  return orNull(() =>
    authenticatedApi<Basket>(`/me/shopping-lists/${encodeURIComponent(id)}/basket`, {
      query: {
        maxStores: options.maxStores,
        minCoverage: options.minCoverage,
        preferredStores: options.preferredStores && options.preferredStores.length > 0 ? options.preferredStores.join(",") : undefined,
      },
    }),
  );
}

export async function getComparison(country: string, region: string, city: string, slugs: string[]): Promise<Comparison | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  cacheTag(DEALS_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || slugs.length === 0) return null;
  try {
    return await apiGet<Comparison>("/compare", { country, region, city, products: slugs.join(",") });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}
