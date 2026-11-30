import { env } from '../../config/env';
import { AppError, ErrorCodes } from '../../utils/app-error';
import { TtlCache } from '../../utils/ttl-cache';
import { type CityDto, toCityDto } from '../cities/city.dto';
import { type CityRepository, cityRepository } from '../cities/city.repository';
import { type CountryDto, toCountryDto } from '../countries/country.dto';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import { type RegionDto, toRegionDto } from '../regions/region.dto';
import { type RegionRepository, regionRepository } from '../regions/region.repository';

export interface CityEntry {
  dto: CityDto;
  postalCodePrefixes: readonly string[];
}

export interface RegionEntry {
  dto: RegionDto;
  cities: CityEntry[];
  citiesBySlug: ReadonlyMap<string, CityEntry>;
}

export interface CountryEntry {
  dto: CountryDto;
  regions: RegionEntry[];
  regionsBySlug: ReadonlyMap<string, RegionEntry>;
}

export interface DirectorySnapshot {
  countries: CountryEntry[];
  countriesBySlug: ReadonlyMap<string, CountryEntry>;
  builtAt: Date;
}

/**
 * In-memory index of the locations that are AVAILABLE to the public:
 *
 * - a city is available when it, its region and its country are all enabled;
 * - a region is available when it is enabled and has at least one available city;
 * - a country is available when it is enabled and has at least one available region.
 *
 * Built with three indexed queries (no N+1) and cached for LOCATION_CACHE_TTL_SECONDS.
 * Admin changes become visible after the TTL, or immediately via `invalidate()`.
 */
export class LocationDirectory {
  private readonly cache: TtlCache<DirectorySnapshot>;

  constructor(
    ttlMs: number,
    private readonly countries: CountryRepository = countryRepository,
    private readonly regions: RegionRepository = regionRepository,
    private readonly cities: CityRepository = cityRepository,
  ) {
    this.cache = new TtlCache<DirectorySnapshot>(ttlMs, 1);
  }

  snapshot(): Promise<DirectorySnapshot> {
    return this.cache.getOrLoad('directory', () => this.build());
  }

  invalidate(): void {
    this.cache.clear();
  }

  async getCountry(countrySlug: string): Promise<CountryEntry> {
    const snapshot = await this.snapshot();
    const country = snapshot.countriesBySlug.get(countrySlug);
    if (!country) {
      throw AppError.notFound('This country is not available', ErrorCodes.LOCATION_NOT_FOUND, [
        { path: 'country', message: `Country "${countrySlug}" is not available` },
      ]);
    }
    return country;
  }

  async getRegion(countrySlug: string, regionSlug: string): Promise<{ country: CountryEntry; region: RegionEntry }> {
    const country = await this.getCountry(countrySlug);
    const region = country.regionsBySlug.get(regionSlug);
    if (!region) {
      throw AppError.notFound('This region is not available', ErrorCodes.LOCATION_NOT_FOUND, [
        { path: 'region', message: `Region "${regionSlug}" is not available in ${country.dto.name}` },
      ]);
    }
    return { country, region };
  }

  async getCity(
    countrySlug: string,
    regionSlug: string,
    citySlug: string,
  ): Promise<{ country: CountryEntry; region: RegionEntry; city: CityEntry }> {
    const { country, region } = await this.getRegion(countrySlug, regionSlug);
    const city = region.citiesBySlug.get(citySlug);
    if (!city) {
      throw AppError.notFound('This city is not available', ErrorCodes.LOCATION_NOT_FOUND, [
        { path: 'city', message: `City "${citySlug}" is not available in ${region.dto.name}` },
      ]);
    }
    return { country, region, city };
  }

  /** An available city by id with its region and country, or null (unknown or disabled). */
  async findCityById(cityId: string): Promise<{ country: CountryEntry; region: RegionEntry; city: CityEntry } | null> {
    const snapshot = await this.snapshot();
    for (const country of snapshot.countries) {
      for (const region of country.regions) {
        const city = region.cities.find((candidate) => candidate.dto.id === cityId);
        if (city) return { country, region, city };
      }
    }
    return null;
  }

  private async build(): Promise<DirectorySnapshot> {
    const countryRecords = await this.countries.findEnabled();
    const regionRecords = await this.regions.findEnabledByCountryIds(countryRecords.map((c) => c._id));
    const cityRecords = await this.cities.findEnabledByRegionIds(regionRecords.map((r) => r._id));

    const citiesByRegionId = new Map<string, typeof cityRecords>();
    for (const city of cityRecords) {
      const key = city.regionId.toString();
      const list = citiesByRegionId.get(key) ?? [];
      list.push(city);
      citiesByRegionId.set(key, list);
    }

    const countries: CountryEntry[] = [];
    for (const country of countryRecords) {
      const regions: RegionEntry[] = [];
      for (const region of regionRecords) {
        if (!region.countryId.equals(country._id)) continue;
        const cities: CityEntry[] = (citiesByRegionId.get(region._id.toString()) ?? [])
          // Guard against inconsistent references: a city must belong to its region's country.
          .filter((city) => city.countryId.equals(country._id))
          .map((city) => ({
            dto: toCityDto(city, region, country),
            postalCodePrefixes: city.postalCodePrefixes ?? [],
          }));
        if (cities.length === 0) continue;
        regions.push({
          dto: toRegionDto(region, country),
          cities,
          citiesBySlug: new Map(cities.map((city) => [city.dto.slug, city])),
        });
      }
      if (regions.length === 0) continue;
      countries.push({
        dto: toCountryDto(country),
        regions,
        regionsBySlug: new Map(regions.map((region) => [region.dto.slug, region])),
      });
    }

    return {
      countries,
      countriesBySlug: new Map(countries.map((country) => [country.dto.slug, country])),
      builtAt: new Date(),
    };
  }
}

export const locationDirectory = new LocationDirectory(env.LOCATION_CACHE_TTL_SECONDS * 1000);
