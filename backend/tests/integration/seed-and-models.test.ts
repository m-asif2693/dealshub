import { seedLocations } from '../../src/database/seeds/seed-locations';
import { CityModel } from '../../src/modules/cities/city.model';
import { CountryModel } from '../../src/modules/countries/country.model';
import { RegionModel } from '../../src/modules/regions/region.model';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';

beforeAll(connectTestDatabase);
beforeEach(clearTestDatabase);
afterAll(disconnectTestDatabase);

describe('seedLocations', () => {
  it('inserts the reference geography with only Canada > Ontario > Toronto enabled', async () => {
    const report = await seedLocations();
    expect(report).toEqual({
      countries: { inserted: 2, updated: 0, unchanged: 0 },
      regions: { inserted: 64, updated: 0, unchanged: 0 },
      cities: { inserted: 1, updated: 0, unchanged: 0 },
    });

    const canada = await CountryModel.findOne({ code: 'CA' }).lean();
    const us = await CountryModel.findOne({ code: 'US' }).lean();
    expect(canada).toMatchObject({ enabled: true, currencyCode: 'CAD', slug: 'ca' });
    expect(us).toMatchObject({ enabled: false, currencyCode: 'USD', postalCodeFormat: 'US_ZIP_CODE' });

    expect(await RegionModel.countDocuments({ countryId: canada!._id })).toBe(13);
    expect(await RegionModel.countDocuments({ countryId: us!._id })).toBe(51);
    const enabledRegions = await RegionModel.find({ enabled: true }).lean();
    expect(enabledRegions.map((r) => r.isoCode)).toEqual(['CA-ON']);

    const pei = await RegionModel.findOne({ isoCode: 'CA-PE' }).lean();
    expect(pei).toMatchObject({ slug: 'prince-edward-island', type: 'province' });
    const dc = await RegionModel.findOne({ isoCode: 'US-DC' }).lean();
    expect(dc).toMatchObject({ slug: 'district-of-columbia', type: 'federal_district' });

    const toronto = await CityModel.findOne({ code: 'CA-ON-TORONTO' }).lean();
    expect(toronto).toMatchObject({
      enabled: true,
      timezone: 'America/Toronto',
      postalCodePrefixes: ['M'],
      location: { type: 'Point', coordinates: [-79.3832, 43.6532] },
    });
  });

  it('is idempotent', async () => {
    await seedLocations();
    const second = await seedLocations();
    expect(second).toEqual({
      countries: { inserted: 0, updated: 0, unchanged: 2 },
      regions: { inserted: 0, updated: 0, unchanged: 64 },
      cities: { inserted: 0, updated: 0, unchanged: 1 },
    });
  });

  it('never overwrites admin-controlled flags, even when syncing reference fields', async () => {
    await seedLocations();
    await CityModel.updateOne({ code: 'CA-ON-TORONTO' }, { enabled: false, sortOrder: 9 });
    await RegionModel.updateOne({ isoCode: 'CA-ON' }, { name: 'Ontario (renamed)' });

    const report = await seedLocations({ sync: true });
    expect(report.regions.updated).toBe(1);

    expect(await RegionModel.findOne({ isoCode: 'CA-ON' }).lean()).toMatchObject({ name: 'Ontario', enabled: true });
    expect(await CityModel.findOne({ code: 'CA-ON-TORONTO' }).lean()).toMatchObject({ enabled: false, sortOrder: 9 });
  });
});

describe('location schema constraints', () => {
  beforeEach(async () => {
    await seedLocations();
  });

  it('rejects invalid time zones and country codes', async () => {
    await expect(
      CountryModel.create({
        code: 'XX1',
        slug: 'xx',
        name: 'Nowhere',
        currencyCode: 'CAD',
        currencySymbol: '$',
        defaultLocale: 'en-CA',
        defaultTimezone: 'Mars/Base',
        dateFormat: 'yyyy-MM-dd',
        regionLabel: 'Region',
        postalCodeFormat: 'CA_POSTAL_CODE',
        postalCodeLabel: 'Postal code',
      }),
    ).rejects.toThrow(/code|time zone/i);
  });

  it('rejects unsupported currencies', async () => {
    const country = new CountryModel({ code: 'FR', slug: 'fr', currencyCode: 'EUR' });
    await expect(country.validate()).rejects.toThrow(/currencyCode/);
  });

  it('enforces unique region slugs within a country', async () => {
    const canada = await CountryModel.findOne({ code: 'CA' }).lean();
    await expect(
      RegionModel.create({
        countryId: canada!._id,
        name: 'Ontario Duplicate',
        code: 'OX',
        isoCode: 'CA-OX',
        slug: 'ontario',
        type: 'province',
      }),
    ).rejects.toThrow(/duplicate key/);
  });

  it('rejects out-of-range coordinates', async () => {
    const toronto = await CityModel.findOne({ code: 'CA-ON-TORONTO' });
    toronto!.location = { type: 'Point', coordinates: [43.6532, -279.3832] };
    await expect(toronto!.validate()).rejects.toThrow(/longitude, latitude/);
  });
});
