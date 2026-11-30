/**
 * Category and product lookups for proxy.ts. A streamed page can only answer 200 + noindex, so a
 * real 404 (and the redirect from a merged product to the product kept) has to be decided before
 * rendering. Each lookup returns null when the API cannot be reached; the page then renders its
 * own not-found state.
 */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TIMEOUT_MS = 2_000;

type Lookup = { found: true; data: { slug?: unknown } } | { found: false } | null;

async function lookup(resource: "categories" | "products", country: string, region: string, city: string, slug: string): Promise<Lookup> {
  if (!SLUG.test(slug) || slug.length > 120) return { found: false };
  const base = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
  const url = new URL(`/api/v1/${resource}/${slug}`, base);
  url.searchParams.set("country", country);
  url.searchParams.set("region", region);
  url.searchParams.set("city", city);
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.INTERNAL_API_KEY) headers["x-internal-api-key"] = process.env.INTERNAL_API_KEY;
  try {
    const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 404 || response.status === 400) return { found: false };
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { slug?: unknown } };
    return { found: true, data: body.data ?? {} };
  } catch {
    return null;
  }
}

export async function categoryExists(country: string, region: string, city: string, slug: string): Promise<boolean | null> {
  const result = await lookup("categories", country, region, city, slug);
  return result === null ? null : result.found;
}

export type ProductLookup = { status: "found"; slug: string } | { status: "missing" } | null;

/** Where a product URL leads: the product itself, the product it was merged into, or nowhere. */
export async function resolveProductSlug(country: string, region: string, city: string, slug: string): Promise<ProductLookup> {
  const result = await lookup("products", country, region, city, slug);
  if (result === null) return null;
  if (!result.found) return { status: "missing" };
  return typeof result.data.slug === "string" && SLUG.test(result.data.slug) ? { status: "found", slug: result.data.slug } : null;
}
