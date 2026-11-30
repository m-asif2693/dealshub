import type { Model } from 'mongoose';
import { CityModel } from '../../modules/cities/city.model';
import { CountryModel } from '../../modules/countries/country.model';
import { RegionModel } from '../../modules/regions/region.model';
import { slugify } from '../../utils/slug';
import { CITY_SEEDS, COUNTRY_SEEDS, REGION_SEEDS } from './reference-data/locations';

export interface SeedCounts {
  inserted: number;
  updated: number;
  unchanged: number;
}

export interface SeedReport {
  countries: SeedCounts;
  regions: SeedCounts;
  cities: SeedCounts;
}

export interface SeedOptions {
  /**
   * When true, reference fields of EXISTING records (names, codes, currency, time zones...)
   * are updated to match the seed files. Operational flags edited by admins (`enabled`,
   * `sortOrder`) are only ever set on insert and are never overwritten.
   */
  sync?: boolean;
}

type Outcome = keyof SeedCounts;

// The helper is shared by the three reference models, whose document types differ.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ReferenceModel = Model<any>;

const emptyCounts = (): SeedCounts => ({ inserted: 0, updated: 0, unchanged: 0 });

/** JSON with sorted keys, so field comparisons don't depend on property order. */
function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, val: unknown) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : val,
  );
}

async function upsertReference(
  model: ReferenceModel,
  filter: Record<string, unknown>,
  reference: Record<string, unknown>,
  insertOnly: Record<string, unknown>,
  sync: boolean,
): Promise<Outcome> {
  const existing = await model.findOne(filter).lean<Record<string, unknown>>().exec();
  if (!existing) {
    await model.create({ ...reference, ...insertOnly });
    return 'inserted';
  }
  if (!sync) return 'unchanged';

  const changes: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(reference)) {
    if (stableStringify(existing[field]) !== stableStringify(value)) changes[field] = value;
  }
  if (Object.keys(changes).length === 0) return 'unchanged';

  await model.updateOne({ _id: existing._id }, { $set: changes }, { runValidators: true }).exec();
  return 'updated';
}

/**
 * Idempotently seeds the location reference data (countries, regions, cities).
 * Safe to run on every deployment.
 */
export async function seedLocations(options: SeedOptions = {}): Promise<SeedReport> {
  const sync = options.sync ?? false;
  const report: SeedReport = { countries: emptyCounts(), regions: emptyCounts(), cities: emptyCounts() };

  await Promise.all([CountryModel.createIndexes(), RegionModel.createIndexes(), CityModel.createIndexes()]);

  const countryIds = new Map<string, unknown>();
  for (const { enabled, sortOrder, ...seed } of COUNTRY_SEEDS) {
    const reference = { ...seed, slug: seed.code.toLowerCase() };
    const outcome = await upsertReference(
      CountryModel,
      { code: seed.code },
      reference,
      { enabled, sortOrder },
      sync,
    );
    report.countries[outcome] += 1;
    const country = await CountryModel.findOne({ code: seed.code }).select('_id').lean().exec();
    countryIds.set(seed.code, country?._id);
  }

  const regionIds = new Map<string, unknown>();
  for (const { enabled, countryCode, ...seed } of REGION_SEEDS) {
    const countryId = countryIds.get(countryCode);
    if (!countryId) throw new Error(`Region ${seed.code} references unknown country ${countryCode}`);
    const reference = {
      ...seed,
      countryId,
      isoCode: `${countryCode}-${seed.code}`,
      slug: slugify(seed.name),
    };
    const outcome = await upsertReference(
      RegionModel,
      { countryId, code: seed.code },
      reference,
      { enabled, sortOrder: 0 },
      sync,
    );
    report.regions[outcome] += 1;
    const region = await RegionModel.findOne({ countryId, code: seed.code }).select('_id').lean().exec();
    regionIds.set(`${countryCode}-${seed.code}`, region?._id);
  }

  for (const { enabled, sortOrder, countryCode, regionCode, coordinates, ...seed } of CITY_SEEDS) {
    const countryId = countryIds.get(countryCode);
    const regionId = regionIds.get(`${countryCode}-${regionCode}`);
    if (!countryId || !regionId) {
      throw new Error(`City ${seed.name} references unknown region ${countryCode}-${regionCode}`);
    }
    const reference = {
      ...seed,
      countryId,
      regionId,
      code: `${countryCode}-${regionCode}-${seed.slug.toUpperCase()}`,
      ...(coordinates ? { location: { type: 'Point', coordinates } } : {}),
    };
    const outcome = await upsertReference(
      CityModel,
      { code: reference.code },
      reference,
      { enabled, sortOrder },
      sync,
    );
    report.cities[outcome] += 1;
  }

  return report;
}
