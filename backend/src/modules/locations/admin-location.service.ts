import type { Types } from 'mongoose';
import type { CurrencyCode } from '../../utils/money';
import type { PostalCodeFormat } from '../../utils/postal-code';
import type { CityRecord } from '../cities/city.model';
import { type CityRepository, cityRepository } from '../cities/city.repository';
import type { CountryRecord } from '../countries/country.model';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import type { RegionRecord } from '../regions/region.model';
import { type RegionRepository, regionRepository } from '../regions/region.repository';

export interface AdminCityDto {
  id: string;
  name: string;
  slug: string;
  code: string;
  enabled: boolean;
  timezone: string;
  coordinates: { latitude: number; longitude: number } | null;
  postalCodePrefixes: string[];
}

export interface AdminRegionDto {
  id: string;
  code: string;
  slug: string;
  name: string;
  enabled: boolean;
  cities: AdminCityDto[];
}

export interface AdminCountryDto {
  id: string;
  code: string;
  slug: string;
  name: string;
  enabled: boolean;
  currencyCode: CurrencyCode;
  regionLabel: string;
  postalCode: { format: PostalCodeFormat; label: string; example: string | null };
  /** Only regions that have at least one city. */
  regions: AdminRegionDto[];
}

export interface CityContext {
  country: CountryRecord;
  region: RegionRecord;
  city: CityRecord;
}

export interface LocationRefs {
  countries: Map<string, CountryRecord>;
  regions: Map<string, RegionRecord>;
  cities: Map<string, CityRecord>;
}

function toAdminCityDto(city: CityRecord): AdminCityDto {
  const coordinates = city.location?.coordinates;
  return {
    id: city._id.toString(),
    name: city.name,
    slug: city.slug,
    code: city.code,
    enabled: city.enabled,
    timezone: city.timezone,
    coordinates: coordinates ? { longitude: coordinates[0], latitude: coordinates[1] } : null,
    postalCodePrefixes: city.postalCodePrefixes ?? [],
  };
}

/**
 * Location data for admin screens. Unlike the public LocationDirectory it includes disabled
 * countries, regions and cities, because admins prepare retailers and stores before a location
 * is switched on.
 */
export class AdminLocationService {
  constructor(
    private readonly countries: CountryRepository = countryRepository,
    private readonly regions: RegionRepository = regionRepository,
    private readonly cities: CityRepository = cityRepository,
  ) {}

  async getTree(): Promise<AdminCountryDto[]> {
    const [countries, cities] = await Promise.all([this.countries.findAll(), this.cities.findAll()]);
    const regionIds = [...new Map(cities.map((city) => [city.regionId.toString(), city.regionId])).values()];
    const regions = await this.regions.findByIds(regionIds);

    return countries.map((country) => ({
      id: country._id.toString(),
      code: country.code,
      slug: country.slug,
      name: country.name,
      enabled: country.enabled,
      currencyCode: country.currencyCode,
      regionLabel: country.regionLabel,
      postalCode: {
        format: country.postalCodeFormat,
        label: country.postalCodeLabel,
        example: country.postalCodeExample ?? null,
      },
      regions: regions
        .filter((region) => region.countryId.equals(country._id))
        .map((region) => ({
          id: region._id.toString(),
          code: region.code,
          slug: region.slug,
          name: region.name,
          enabled: region.enabled,
          cities: cities.filter((city) => city.regionId.equals(region._id)).map(toAdminCityDto),
        })),
    }));
  }

  /** A city with its region and country, or null when any link is missing. */
  async getCityContext(cityId: Types.ObjectId | string): Promise<CityContext | null> {
    const city = await this.cities.findById(cityId);
    if (!city) return null;
    const [region, country] = await Promise.all([this.regions.findById(city.regionId), this.countries.findById(city.countryId)]);
    if (!region || !country || !region.countryId.equals(country._id)) return null;
    return { country, region, city };
  }

  async getRefs(ids: {
    countryIds?: readonly Types.ObjectId[];
    regionIds?: readonly Types.ObjectId[];
    cityIds?: readonly Types.ObjectId[];
  }): Promise<LocationRefs> {
    const [countries, regions, cities] = await Promise.all([
      this.countries.findByIds(ids.countryIds ?? []),
      this.regions.findByIds(ids.regionIds ?? []),
      this.cities.findByIds(ids.cityIds ?? []),
    ]);
    return {
      countries: new Map(countries.map((record) => [record._id.toString(), record])),
      regions: new Map(regions.map((record) => [record._id.toString(), record])),
      cities: new Map(cities.map((record) => [record._id.toString(), record])),
    };
  }
}

export const adminLocationService = new AdminLocationService();
