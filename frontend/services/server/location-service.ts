import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isValidLocationSlugs } from "@/features/location/location-cookie";
import { ApiError } from "@/lib/api/http";
import type { City, Country, LocationContext, LocationTreeCountry, Region } from "@/types/location";
import { apiGet } from "./api-client";

/**
 * Location data for Server Components and Server Actions.
 *
 * Reads are cached with `use cache` (location data changes rarely) and tagged so an admin
 * change can invalidate them on demand. "Not available" answers are returned as null/[]
 * inside the cached scope; unexpected failures (API down) throw and are never cached.
 */
export const LOCATIONS_CACHE_TAG = "locations";

function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 400);
}

export async function getAvailableCountries(): Promise<Country[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(LOCATIONS_CACHE_TAG);
  return apiGet<Country[]>("/countries");
}

export async function getAvailableRegions(country: string): Promise<Region[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(LOCATIONS_CACHE_TAG);
  try {
    return await apiGet<Region[]>("/regions", { country });
  } catch (error) {
    if (isUnavailable(error)) return [];
    throw error;
  }
}

export async function getAvailableCities(country: string, region: string): Promise<City[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(LOCATIONS_CACHE_TAG);
  try {
    return await apiGet<City[]>("/cities", { country, region });
  } catch (error) {
    if (isUnavailable(error)) return [];
    throw error;
  }
}

export async function getLocationTree(): Promise<LocationTreeCountry[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(LOCATIONS_CACHE_TAG);
  return apiGet<LocationTreeCountry[]>("/locations/tree");
}

/** The validated context for a city URL, or null when that location is not available. */
export async function getLocationContext(country: string, region: string, city: string): Promise<LocationContext | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(LOCATIONS_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city)) return null;
  try {
    return await apiGet<LocationContext>("/locations/resolve", { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

/** Uncached resolution including a user's postal code (used when saving a location). */
export async function resolveLocation(input: {
  country: string;
  region: string;
  city: string;
  postalCode?: string;
}): Promise<LocationContext> {
  return apiGet<LocationContext>("/locations/resolve", input);
}
