import type { CountryRecord } from '../countries/country.model';
import type { RegionRecord, RegionType } from './region.model';

/** Public representation of a province, territory or state. */
export interface RegionDto {
  id: string;
  countryCode: string;
  countrySlug: string;
  code: string;
  isoCode: string;
  slug: string;
  name: string;
  type: RegionType;
  timezone: string | null;
}

export function toRegionDto(region: RegionRecord, country: CountryRecord): RegionDto {
  return {
    id: region._id.toString(),
    countryCode: country.code,
    countrySlug: country.slug,
    code: region.code,
    isoCode: region.isoCode,
    slug: region.slug,
    name: region.name,
    type: region.type,
    timezone: region.timezone ?? null,
  };
}
