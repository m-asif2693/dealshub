import { parseApiResponse } from "@/lib/api/http";
import type { LocationTreeCountry } from "@/types/location";
import { buildCityPath } from "./location-cookie";

/**
 * Paths ("/ca/ontario/toronto") of every available city, for proxy.ts.
 *
 * Proxy runs before rendering, so it is the only place an unknown city can still be answered
 * with a real HTTP 404 (pages stream with a 200 status). The list is small and cached in
 * memory for a minute. If the API cannot be reached this returns null and the proxy lets the
 * request through: the page then shows its own "not available" state with `noindex`.
 */
const TTL_MS = 60_000;
const TIMEOUT_MS = 2_000;

let cached: { paths: ReadonlySet<string>; expiresAt: number } | null = null;
let inFlight: Promise<ReadonlySet<string> | null> | null = null;

export async function getAvailableCityPaths(): Promise<ReadonlySet<string> | null> {
  if (cached && cached.expiresAt > Date.now()) return cached.paths;
  inFlight ??= loadAvailableCityPaths().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function loadAvailableCityPaths(): Promise<ReadonlySet<string> | null> {
  const base = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.INTERNAL_API_KEY) headers["x-internal-api-key"] = process.env.INTERNAL_API_KEY;

  try {
    const response = await fetch(new URL("/api/v1/locations/tree", base), {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const tree = await parseApiResponse<LocationTreeCountry[]>(response);
    const paths = new Set(
      tree.flatMap((country) =>
        country.regions.flatMap((region) =>
          region.cities.map((city) => buildCityPath({ country: country.slug, region: region.slug, city: city.slug })),
        ),
      ),
    );
    cached = { paths, expiresAt: Date.now() + TTL_MS };
    return paths;
  } catch (error) {
    console.error("Could not load available locations; letting the page decide", error);
    return null;
  }
}

/** Test helper. */
export function resetAvailableCityPathsCache(): void {
  cached = null;
  inFlight = null;
}
