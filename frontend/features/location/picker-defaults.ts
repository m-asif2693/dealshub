import "server-only";
import { getAvailableCities, getAvailableRegions } from "@/services/server/location-service";
import type { City, Country, Region } from "@/types/location";
import type { SavedLocation } from "./location-cookie";
import { validatePostalCode } from "./postal-code";

export interface LocationPickerDefaults {
  initialCountry?: string;
  initialRegion?: string;
  initialCity?: string;
  initialPostalCode?: string;
  initialRegions: Region[];
  initialCities: City[];
}

/**
 * Pre-fills the location picker on the server: the visitor's saved location if it is still
 * available, otherwise any level that has exactly one option (e.g. Canada > Ontario > Toronto
 * at launch). The visitor still confirms the choice before anything is saved.
 */
export async function getLocationPickerDefaults(
  countries: Country[],
  saved: SavedLocation | null,
): Promise<LocationPickerDefaults> {
  const country =
    countries.find((c) => c.slug === saved?.country) ?? (countries.length === 1 ? countries[0] : undefined);
  if (!country) return { initialRegions: [], initialCities: [] };

  const regions = await getAvailableRegions(country.slug);
  const useSaved = saved?.country === country.slug;
  const region =
    (useSaved ? regions.find((r) => r.slug === saved?.region) : undefined) ?? (regions.length === 1 ? regions[0] : undefined);
  if (!region) return { initialCountry: country.slug, initialRegions: regions, initialCities: [] };

  const cities = await getAvailableCities(country.slug, region.slug);
  const city =
    (useSaved && saved?.region === region.slug ? cities.find((c) => c.slug === saved?.city) : undefined) ??
    (cities.length === 1 ? cities[0] : undefined);

  let initialPostalCode: string | undefined;
  if (useSaved && saved?.postalCode && city?.slug === saved.city) {
    const check = validatePostalCode(country.postalCode.format, saved.postalCode);
    if (check.valid) initialPostalCode = check.normalized;
  }

  return {
    initialCountry: country.slug,
    initialRegion: region.slug,
    initialCity: city?.slug,
    initialPostalCode,
    initialRegions: regions,
    initialCities: cities,
  };
}
