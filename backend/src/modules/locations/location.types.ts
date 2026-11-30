import type { CityDto } from '../cities/city.dto';
import type { CountryDto } from '../countries/country.dto';
import type { RegionDto } from '../regions/region.dto';

/**
 * The validated location every location-based request runs in.
 * Resolved by the backend from URL/query slugs; never trusted from the client as-is.
 */
export interface LocationContext {
  country: CountryDto;
  region: RegionDto;
  city: CityDto;
  /** Normalised postal/ZIP code when the user supplied one, otherwise null. */
  postalCode: string | null;
}

export interface LocationInput {
  country: string;
  region: string;
  city: string;
  postalCode?: string | undefined;
}

export interface LocationTreeRegion extends RegionDto {
  cities: CityDto[];
}

export interface LocationTreeCountry extends CountryDto {
  regions: LocationTreeRegion[];
}
