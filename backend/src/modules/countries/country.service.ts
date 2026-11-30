import { type LocationDirectory, locationDirectory } from '../locations/location-directory';
import type { CountryDto } from './country.dto';

/** Public country reads. Only countries with at least one available city are returned. */
export class CountryService {
  constructor(private readonly directory: LocationDirectory = locationDirectory) {}

  async listAvailable(): Promise<CountryDto[]> {
    const snapshot = await this.directory.snapshot();
    return snapshot.countries.map((country) => country.dto);
  }

  async getAvailable(countrySlug: string): Promise<CountryDto> {
    return (await this.directory.getCountry(countrySlug)).dto;
  }
}

export const countryService = new CountryService();
