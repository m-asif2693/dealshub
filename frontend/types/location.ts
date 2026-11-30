/** Mirrors the API's location DTOs (backend/src/modules/{countries,regions,cities,locations}). */

export type CurrencyCode = "CAD" | "USD";

export type PostalCodeFormat = "CA_POSTAL_CODE" | "US_ZIP_CODE";

export interface Country {
  id: string;
  code: string;
  slug: string;
  name: string;
  currencyCode: CurrencyCode;
  currencySymbol: string;
  defaultLocale: string;
  defaultTimezone: string;
  dateFormat: string;
  regionLabel: string;
  postalCode: {
    format: PostalCodeFormat;
    label: string;
    example: string | null;
  };
}

export type RegionType = "province" | "territory" | "state" | "federal_district" | "other";

export interface Region {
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

export interface City {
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

export interface LocationContext {
  country: Country;
  region: Region;
  city: City;
  postalCode: string | null;
}

export interface LocationTreeRegion extends Region {
  cities: City[];
}

export interface LocationTreeCountry extends Country {
  regions: LocationTreeRegion[];
}
