import type { City, Country, LocationContext, Region } from "@/types/location";

/** Test fixtures mirroring the API's reference data (not shown to users). */
export const canada: Country = {
  id: "c1",
  code: "CA",
  slug: "ca",
  name: "Canada",
  currencyCode: "CAD",
  currencySymbol: "$",
  defaultLocale: "en-CA",
  defaultTimezone: "America/Toronto",
  dateFormat: "yyyy-MM-dd",
  regionLabel: "Province or territory",
  postalCode: { format: "CA_POSTAL_CODE", label: "Postal code", example: "M5V 2T6" },
};

export const unitedStates: Country = {
  id: "c2",
  code: "US",
  slug: "us",
  name: "United States",
  currencyCode: "USD",
  currencySymbol: "$",
  defaultLocale: "en-US",
  defaultTimezone: "America/New_York",
  dateFormat: "MM/dd/yyyy",
  regionLabel: "State",
  postalCode: { format: "US_ZIP_CODE", label: "ZIP code", example: "10001" },
};

export const ontario: Region = {
  id: "r1",
  countryCode: "CA",
  countrySlug: "ca",
  code: "ON",
  isoCode: "CA-ON",
  slug: "ontario",
  name: "Ontario",
  type: "province",
  timezone: "America/Toronto",
};

export const quebec: Region = { ...ontario, id: "r2", code: "QC", isoCode: "CA-QC", slug: "quebec", name: "Quebec" };

export const toronto: City = {
  id: "ci1",
  countryCode: "CA",
  countrySlug: "ca",
  regionCode: "ON",
  regionSlug: "ontario",
  code: "CA-ON-TORONTO",
  slug: "toronto",
  name: "Toronto",
  timezone: "America/Toronto",
  coordinates: { latitude: 43.6532, longitude: -79.3832 },
};

export const torontoContext: LocationContext = { country: canada, region: ontario, city: toronto, postalCode: null };
