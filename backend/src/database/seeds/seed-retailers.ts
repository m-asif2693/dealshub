import { CountryModel, type CountryRecord } from '../../modules/countries/country.model';
import { RetailerModel } from '../../modules/retailers/retailer.model';
import { PREPARED_RETAILERS } from './reference-data/retailers';
import type { SeedCounts } from './seed-locations';

/**
 * Inserts the prepared retailer configurations that do not exist yet (matched by country + slug).
 * Existing retailers are never touched: once created they belong to the admins.
 * Requires the location seed to have run (countries must exist).
 */
export async function seedPreparedRetailers(): Promise<SeedCounts> {
  const counts: SeedCounts = { inserted: 0, updated: 0, unchanged: 0 };
  await RetailerModel.createIndexes();

  const countries = await CountryModel.find({}).lean<CountryRecord[]>().exec();
  const countriesByCode = new Map(countries.map((country) => [country.code, country]));

  for (const seed of PREPARED_RETAILERS) {
    const country = countriesByCode.get(seed.countryCode);
    if (!country) throw new Error(`Country ${seed.countryCode} is missing; run the location seed first`);

    if (await RetailerModel.exists({ countryId: country._id, slug: seed.slug })) {
      counts.unchanged += 1;
      continue;
    }
    await RetailerModel.create({
      name: seed.name,
      slug: seed.slug,
      description: null,
      websiteUrl: seed.websiteUrl,
      officialFlyerUrl: null,
      countryId: country._id,
      countryCode: country.code,
      currencyCode: country.currencyCode,
      logo: null,
      integrationStatus: 'not_started',
      integrationNotes: null,
      enabled: false,
      archivedAt: null,
      createdBy: null,
      updatedBy: null,
    });
    counts.inserted += 1;
  }
  return counts;
}
