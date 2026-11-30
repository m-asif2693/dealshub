import { parseApiResponse } from "@/lib/api/http";
import type { Suggestion } from "@/types/deals";

export interface CitySlugs {
  country: string;
  region: string;
  city: string;
}

/** Autocomplete for the search box (same-origin `/api/v1`, like the location picker). */
export async function fetchSuggestions(location: CitySlugs, q: string, signal?: AbortSignal): Promise<Suggestion[]> {
  const params = new URLSearchParams({ country: location.country, region: location.region, city: location.city, q });
  const response = await fetch(`/api/v1/search/suggest?${params}`, { headers: { accept: "application/json" }, signal });
  return parseApiResponse<Suggestion[]>(response);
}
