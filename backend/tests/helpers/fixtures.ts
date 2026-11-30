import { CityModel } from '../../src/modules/cities/city.model';
import { CountryModel } from '../../src/modules/countries/country.model';
import { RegionModel } from '../../src/modules/regions/region.model';

/**
 * Test fixtures for the United States, which the reference seed creates DISABLED and
 * without cities. Used to prove country isolation once a second country is active.
 */
export async function enableUnitedStatesWithNewYorkCity(): Promise<void> {
  const us = await CountryModel.findOneAndUpdate({ code: 'US' }, { enabled: true }, { returnDocument: 'after' }).lean();
  if (!us) throw new Error('Seed the reference data before calling this fixture');
  const newYork = await RegionModel.findOneAndUpdate(
    { countryId: us._id, code: 'NY' },
    { enabled: true },
    { returnDocument: 'after' },
  ).lean();
  if (!newYork) throw new Error('New York region missing from seed');
  await CityModel.create({
    countryId: us._id,
    regionId: newYork._id,
    name: 'New York City',
    slug: 'new-york-city',
    code: 'US-NY-NEW-YORK-CITY',
    timezone: 'America/New_York',
    postalCodePrefixes: [],
    enabled: true,
    sortOrder: 1,
  });
}
