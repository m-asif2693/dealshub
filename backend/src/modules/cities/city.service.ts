import { type LocationDirectory, locationDirectory } from '../locations/location-directory';
import type { CityDto } from './city.dto';

/** Public city reads. Only cities whose region and country are enabled are returned. */
export class CityService {
  constructor(private readonly directory: LocationDirectory = locationDirectory) {}

  async listAvailable(countrySlug: string, regionSlug: string): Promise<CityDto[]> {
    const { region } = await this.directory.getRegion(countrySlug, regionSlug);
    return region.cities.map((city) => city.dto);
  }
}

export const cityService = new CityService();
