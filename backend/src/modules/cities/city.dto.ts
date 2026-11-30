import type { CountryRecord } from '../countries/country.model';
import type { RegionRecord } from '../regions/region.model';
import type { CityRecord } from './city.model';

/** Public representation of a city. */
export interface CityDto {
  id: string;
  countryCode: string;
  countrySlug: string;
  regionCode: string;
  regionSlug: string;
  code: string;
  slug: string;
  name: string;
  timezone: string;
  coordinates: { latitude: number; longitude: number } | null;
}

export function toCityDto(city: CityRecord, region: RegionRecord, country: CountryRecord): CityDto {
  const coordinates = city.location?.coordinates;
  return {
    id: city._id.toString(),
    countryCode: country.code,
    countrySlug: country.slug,
    regionCode: region.code,
    regionSlug: region.slug,
    code: city.code,
    slug: city.slug,
    name: city.name,
    timezone: city.timezone,
    coordinates: coordinates ? { longitude: coordinates[0], latitude: coordinates[1] } : null,
  };
}
