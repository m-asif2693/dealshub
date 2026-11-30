/**
 * Whether a store page exists, for proxy.ts (a streamed page can only answer 200 + noindex, so a
 * real 404 for unknown stores has to be decided before rendering). Returns null when the API
 * cannot be reached, in which case the page renders its own not-found state.
 */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TIMEOUT_MS = 2_000;

export async function storeExists(country: string, region: string, city: string, storeSlug: string): Promise<boolean | null> {
  if (!SLUG.test(storeSlug) || storeSlug.length > 120) return false;
  const base = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
  const url = new URL(`/api/v1/stores/${storeSlug}`, base);
  url.searchParams.set("country", country);
  url.searchParams.set("region", region);
  url.searchParams.set("city", city);
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.INTERNAL_API_KEY) headers["x-internal-api-key"] = process.env.INTERNAL_API_KEY;
  try {
    const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) return true;
    if (response.status === 404 || response.status === 400) return false;
    return null;
  } catch {
    return null;
  }
}
