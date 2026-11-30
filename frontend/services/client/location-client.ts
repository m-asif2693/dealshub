import { parseApiResponse } from "@/lib/api/http";
import type { City, Region } from "@/types/location";

/**
 * Browser-side location lookups. Requests go to same-origin `/api/v1/*`, which is routed to
 * the Express API (Next.js rewrite locally, load balancer path routing in production).
 */
export async function fetchRegions(country: string, signal?: AbortSignal): Promise<Region[]> {
  const params = new URLSearchParams({ country });
  const response = await fetch(`/api/v1/regions?${params}`, { headers: { accept: "application/json" }, signal });
  return parseApiResponse<Region[]>(response);
}

export async function fetchCities(country: string, region: string, signal?: AbortSignal): Promise<City[]> {
  const params = new URLSearchParams({ country, region });
  const response = await fetch(`/api/v1/cities?${params}`, { headers: { accept: "application/json" }, signal });
  return parseApiResponse<City[]>(response);
}
