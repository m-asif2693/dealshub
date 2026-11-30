import type { CurrencyCode } from '../../../utils/money';
import type { PostalCodeFormat } from '../../../utils/postal-code';
import type { RegionType } from '../../../modules/regions/region.model';

/**
 * REFERENCE DATA (not demo data): real countries, ISO 3166-2 subdivisions and IANA time zones.
 *
 * Launch scope: Canada > Ontario > Toronto is enabled. The United States and every other
 * province/state are seeded DISABLED so they can be activated from the admin dashboard
 * (Phases 10-11) once their retailers and data sources are ready.
 *
 * Region time zones are the subdivision's primary zone and only a default: cities carry
 * their own authoritative time zone (several provinces/states span multiple zones).
 */

export interface CountrySeed {
  code: string;
  name: string;
  currencyCode: CurrencyCode;
  currencySymbol: string;
  defaultLocale: string;
  supportedLocales: string[];
  defaultTimezone: string;
  dateFormat: string;
  regionLabel: string;
  postalCodeFormat: PostalCodeFormat;
  postalCodeLabel: string;
  postalCodeExample: string;
  enabled: boolean;
  sortOrder: number;
}

export interface RegionSeed {
  countryCode: string;
  code: string;
  name: string;
  type: RegionType;
  timezone: string;
  enabled: boolean;
}

export interface CitySeed {
  countryCode: string;
  regionCode: string;
  name: string;
  slug: string;
  timezone: string;
  /** [longitude, latitude] of the approximate city centre. */
  coordinates?: [number, number];
  postalCodePrefixes: string[];
  enabled: boolean;
  sortOrder: number;
}

export const COUNTRY_SEEDS: CountrySeed[] = [
  {
    code: 'CA',
    name: 'Canada',
    currencyCode: 'CAD',
    currencySymbol: '$',
    defaultLocale: 'en-CA',
    supportedLocales: ['en-CA', 'fr-CA'],
    defaultTimezone: 'America/Toronto',
    dateFormat: 'yyyy-MM-dd',
    regionLabel: 'Province or territory',
    postalCodeFormat: 'CA_POSTAL_CODE',
    postalCodeLabel: 'Postal code',
    postalCodeExample: 'M5V 2T6',
    enabled: true,
    sortOrder: 1,
  },
  {
    code: 'US',
    name: 'United States',
    currencyCode: 'USD',
    currencySymbol: '$',
    defaultLocale: 'en-US',
    supportedLocales: ['en-US', 'es-US'],
    defaultTimezone: 'America/New_York',
    dateFormat: 'MM/dd/yyyy',
    regionLabel: 'State',
    postalCodeFormat: 'US_ZIP_CODE',
    postalCodeLabel: 'ZIP code',
    postalCodeExample: '10001',
    enabled: false,
    sortOrder: 2,
  },
];

const ca = (code: string, name: string, type: RegionType, timezone: string, enabled = false): RegionSeed => ({
  countryCode: 'CA',
  code,
  name,
  type,
  timezone,
  enabled,
});

const us = (code: string, name: string, timezone: string, type: RegionType = 'state'): RegionSeed => ({
  countryCode: 'US',
  code,
  name,
  type,
  timezone,
  enabled: false,
});

export const REGION_SEEDS: RegionSeed[] = [
  // Canada: 10 provinces and 3 territories
  ca('AB', 'Alberta', 'province', 'America/Edmonton'),
  ca('BC', 'British Columbia', 'province', 'America/Vancouver'),
  ca('MB', 'Manitoba', 'province', 'America/Winnipeg'),
  ca('NB', 'New Brunswick', 'province', 'America/Moncton'),
  ca('NL', 'Newfoundland and Labrador', 'province', 'America/St_Johns'),
  ca('NS', 'Nova Scotia', 'province', 'America/Halifax'),
  ca('ON', 'Ontario', 'province', 'America/Toronto', true),
  ca('PE', 'Prince Edward Island', 'province', 'America/Halifax'),
  ca('QC', 'Quebec', 'province', 'America/Toronto'),
  ca('SK', 'Saskatchewan', 'province', 'America/Regina'),
  ca('NT', 'Northwest Territories', 'territory', 'America/Edmonton'),
  ca('NU', 'Nunavut', 'territory', 'America/Iqaluit'),
  ca('YT', 'Yukon', 'territory', 'America/Whitehorse'),

  // United States: 50 states and the District of Columbia (all disabled until Phase 11)
  us('AL', 'Alabama', 'America/Chicago'),
  us('AK', 'Alaska', 'America/Anchorage'),
  us('AZ', 'Arizona', 'America/Phoenix'),
  us('AR', 'Arkansas', 'America/Chicago'),
  us('CA', 'California', 'America/Los_Angeles'),
  us('CO', 'Colorado', 'America/Denver'),
  us('CT', 'Connecticut', 'America/New_York'),
  us('DE', 'Delaware', 'America/New_York'),
  us('DC', 'District of Columbia', 'America/New_York', 'federal_district'),
  us('FL', 'Florida', 'America/New_York'),
  us('GA', 'Georgia', 'America/New_York'),
  us('HI', 'Hawaii', 'Pacific/Honolulu'),
  us('ID', 'Idaho', 'America/Boise'),
  us('IL', 'Illinois', 'America/Chicago'),
  us('IN', 'Indiana', 'America/Indiana/Indianapolis'),
  us('IA', 'Iowa', 'America/Chicago'),
  us('KS', 'Kansas', 'America/Chicago'),
  us('KY', 'Kentucky', 'America/New_York'),
  us('LA', 'Louisiana', 'America/Chicago'),
  us('ME', 'Maine', 'America/New_York'),
  us('MD', 'Maryland', 'America/New_York'),
  us('MA', 'Massachusetts', 'America/New_York'),
  us('MI', 'Michigan', 'America/Detroit'),
  us('MN', 'Minnesota', 'America/Chicago'),
  us('MS', 'Mississippi', 'America/Chicago'),
  us('MO', 'Missouri', 'America/Chicago'),
  us('MT', 'Montana', 'America/Denver'),
  us('NE', 'Nebraska', 'America/Chicago'),
  us('NV', 'Nevada', 'America/Los_Angeles'),
  us('NH', 'New Hampshire', 'America/New_York'),
  us('NJ', 'New Jersey', 'America/New_York'),
  us('NM', 'New Mexico', 'America/Denver'),
  us('NY', 'New York', 'America/New_York'),
  us('NC', 'North Carolina', 'America/New_York'),
  us('ND', 'North Dakota', 'America/Chicago'),
  us('OH', 'Ohio', 'America/New_York'),
  us('OK', 'Oklahoma', 'America/Chicago'),
  us('OR', 'Oregon', 'America/Los_Angeles'),
  us('PA', 'Pennsylvania', 'America/New_York'),
  us('RI', 'Rhode Island', 'America/New_York'),
  us('SC', 'South Carolina', 'America/New_York'),
  us('SD', 'South Dakota', 'America/Chicago'),
  us('TN', 'Tennessee', 'America/Chicago'),
  us('TX', 'Texas', 'America/Chicago'),
  us('UT', 'Utah', 'America/Denver'),
  us('VT', 'Vermont', 'America/New_York'),
  us('VA', 'Virginia', 'America/New_York'),
  us('WA', 'Washington', 'America/Los_Angeles'),
  us('WV', 'West Virginia', 'America/New_York'),
  us('WI', 'Wisconsin', 'America/Chicago'),
  us('WY', 'Wyoming', 'America/Denver'),
];

export const CITY_SEEDS: CitySeed[] = [
  {
    countryCode: 'CA',
    regionCode: 'ON',
    name: 'Toronto',
    slug: 'toronto',
    timezone: 'America/Toronto',
    coordinates: [-79.3832, 43.6532],
    // Every Toronto forward sortation area (FSA) begins with "M".
    postalCodePrefixes: ['M'],
    enabled: true,
    sortOrder: 1,
  },
];
