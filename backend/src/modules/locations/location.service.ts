import { AppError, ErrorCodes } from '../../utils/app-error';
import { normalizePostalCode, postalCodeMatchesPrefixes } from '../../utils/postal-code';
import { type LocationDirectory, locationDirectory } from './location-directory';
import type { LocationContext, LocationInput, LocationTreeCountry } from './location.types';

export class LocationService {
  constructor(private readonly directory: LocationDirectory = locationDirectory) {}

  /**
   * Resolves country/region/city slugs into a validated LocationContext.
   * Throws 404 LOCATION_NOT_FOUND when any level is unknown or unavailable, and
   * 400 INVALID_POSTAL_CODE / POSTAL_CODE_OUTSIDE_CITY for a bad postal code.
   */
  async resolve(input: LocationInput): Promise<LocationContext> {
    const { country, region, city } = await this.directory.getCity(input.country, input.region, input.city);

    let postalCode: string | null = null;
    if (input.postalCode) {
      const result = normalizePostalCode(country.dto.postalCode.format, input.postalCode);
      if (!result.valid) {
        throw new AppError(400, ErrorCodes.INVALID_POSTAL_CODE, result.reason, {
          details: [{ path: 'postalCode', message: result.reason }],
        });
      }
      if (!postalCodeMatchesPrefixes(result.normalized, city.postalCodePrefixes)) {
        const message = `${result.normalized} is not a ${country.dto.postalCode.label.toLowerCase()} in ${city.dto.name}`;
        throw new AppError(400, ErrorCodes.POSTAL_CODE_OUTSIDE_CITY, message, {
          details: [{ path: 'postalCode', message }],
        });
      }
      postalCode = result.normalized;
    }

    return { country: country.dto, region: region.dto, city: city.dto, postalCode };
  }

  /** The location of an available city by id (shopper data stores city ids), or null. */
  async contextForCity(cityId: string): Promise<LocationContext | null> {
    const found = await this.directory.findCityById(cityId);
    return found ? { country: found.country.dto, region: found.region.dto, city: found.city.dto, postalCode: null } : null;
  }

  /** Nested countries -> regions -> cities of everything currently available. */
  async getTree(): Promise<LocationTreeCountry[]> {
    const snapshot = await this.directory.snapshot();
    return snapshot.countries.map((country) => ({
      ...country.dto,
      regions: country.regions.map((region) => ({
        ...region.dto,
        cities: region.cities.map((city) => city.dto),
      })),
    }));
  }
}

export const locationService = new LocationService();
