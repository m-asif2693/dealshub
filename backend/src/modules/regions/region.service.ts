import { type LocationDirectory, locationDirectory } from '../locations/location-directory';
import type { RegionDto } from './region.dto';

/** Public region reads. Only regions with at least one available city are returned. */
export class RegionService {
  constructor(private readonly directory: LocationDirectory = locationDirectory) {}

  async listAvailable(countrySlug: string): Promise<RegionDto[]> {
    const country = await this.directory.getCountry(countrySlug);
    return country.regions.map((region) => region.dto);
  }
}

export const regionService = new RegionService();
