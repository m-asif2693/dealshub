import type { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import type { CityRecord } from '../cities/city.model';
import type { CityRepository } from '../cities/city.repository';
import type { CountryRecord } from '../countries/country.model';
import type { RegionRepository } from '../regions/region.repository';
import type { RetailerRecord } from '../retailers/retailer.model';
import type { StoreRepository } from '../stores/store.repository';
import type { DealScope } from './deal-rules';

export interface OfferAreaInput {
  scope: DealScope;
  storeId?: string | null | undefined;
  cityId?: string | null | undefined;
  regionId?: string | null | undefined;
}

/** Where an offer or a flyer applies, resolved and checked against the retailer's country. */
export interface OfferArea {
  storeId: Types.ObjectId | null;
  regionId: Types.ObjectId | null;
  /** Every city covered (store: its city; region/national: the cities at the time of saving). */
  cities: CityRecord[];
  /** Time zone dates are read in: the store's, else the city's (or region's, when uniform), else the country's. */
  timezone: string;
}

export interface OfferAreaDeps {
  stores: StoreRepository;
  cities: CityRepository;
  regions: RegionRepository;
}

/**
 * Resolves the store, city, province/state or country an offer (deal or flyer) covers. Shared by
 * deals and flyers so both follow the same rules and error messages.
 */
export async function resolveOfferArea(
  deps: OfferAreaDeps,
  retailer: RetailerRecord,
  country: CountryRecord,
  input: OfferAreaInput,
): Promise<OfferArea> {
  switch (input.scope) {
    case 'store': {
      const store = input.storeId ? await deps.stores.findById(input.storeId) : null;
      if (!store || !store.retailerId.equals(retailer._id)) throw AppError.invalidField('body.storeId', `Choose one of ${retailer.name}'s stores`);
      if (store.archivedAt) throw AppError.invalidField('body.storeId', 'This store is archived');
      const city = await deps.cities.findById(store.cityId);
      if (!city) throw AppError.invalidField('body.storeId', "This store's city no longer exists");
      return { storeId: store._id, regionId: store.regionId, cities: [city], timezone: store.timezone };
    }
    case 'city': {
      const city = input.cityId ? await deps.cities.findById(input.cityId) : null;
      if (!city || !city.countryId.equals(retailer.countryId)) throw AppError.invalidField('body.cityId', `Choose a city in ${country.name}`);
      return { storeId: null, regionId: city.regionId, cities: [city], timezone: city.timezone };
    }
    case 'region': {
      const region = input.regionId ? await deps.regions.findById(input.regionId) : null;
      if (!region || !region.countryId.equals(retailer.countryId)) {
        throw AppError.invalidField('body.regionId', `Choose a ${country.regionLabel.toLowerCase()} in ${country.name}`);
      }
      const cities = await deps.cities.findByRegionId(region._id);
      if (cities.length === 0) throw AppError.invalidField('body.regionId', `${region.name} has no cities on DealsHub yet`);
      const zones = new Set(cities.map((city) => city.timezone));
      return { storeId: null, regionId: region._id, cities, timezone: zones.size === 1 ? [...zones][0]! : country.defaultTimezone };
    }
    case 'national': {
      const cities = await deps.cities.findByCountryId(retailer.countryId);
      if (cities.length === 0) throw AppError.invalidField('body.scope', `${country.name} has no cities on DealsHub yet`);
      return { storeId: null, regionId: null, cities, timezone: country.defaultTimezone };
    }
  }
}
