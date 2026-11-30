import request from 'supertest';
import { createApp } from '../../src/app';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { CityModel } from '../../src/modules/cities/city.model';
import { RegionModel } from '../../src/modules/regions/region.model';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { enableUnitedStatesWithNewYorkCity } from '../helpers/fixtures';

const app = createApp();

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
});
afterAll(disconnectTestDatabase);

describe('GET /api/v1/countries', () => {
  it('lists only available countries (US is seeded disabled)', async () => {
    const res = await request(app).get('/api/v1/countries').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      code: 'CA',
      slug: 'ca',
      name: 'Canada',
      currencyCode: 'CAD',
      currencySymbol: '$',
      defaultLocale: 'en-CA',
      defaultTimezone: 'America/Toronto',
      regionLabel: 'Province or territory',
      postalCode: { format: 'CA_POSTAL_CODE', label: 'Postal code', example: 'M5V 2T6' },
    });
    expect(res.headers['cache-control']).toMatch(/^public, max-age=60/);
  });

  it('returns one available country by slug, case-insensitively', async () => {
    const res = await request(app).get('/api/v1/countries/CA').expect(200);
    expect(res.body.data.code).toBe('CA');
  });

  it('returns 404 for a disabled country and 400 for a malformed one', async () => {
    const notFound = await request(app).get('/api/v1/countries/us').expect(404);
    expect(notFound.body.error).toMatchObject({ code: 'LOCATION_NOT_FOUND' });
    const invalid = await request(app).get('/api/v1/countries/canada').expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/v1/regions', () => {
  it('lists only enabled regions that have an available city', async () => {
    const res = await request(app).get('/api/v1/regions').query({ country: 'ca' }).expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ code: 'ON', isoCode: 'CA-ON', slug: 'ontario', name: 'Ontario', type: 'province' }),
    ]);
  });

  it('validates the country parameter', async () => {
    const res = await request(app).get('/api/v1/regions').expect(400);
    expect(res.body.error.details).toEqual([expect.objectContaining({ path: 'query.country' })]);
    await request(app).get('/api/v1/regions').query({ country: 'us' }).expect(404);
  });

  it('is not vulnerable to operator injection through the query string', async () => {
    await request(app).get('/api/v1/regions?country[$ne]=zz').expect(400);
    await request(app).get('/api/v1/regions?country=ca&country=us').expect(400);
  });
});

describe('GET /api/v1/cities', () => {
  it('lists available cities in a region', async () => {
    const res = await request(app).get('/api/v1/cities').query({ country: 'ca', region: 'ontario' }).expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({
        code: 'CA-ON-TORONTO',
        slug: 'toronto',
        name: 'Toronto',
        timezone: 'America/Toronto',
        countrySlug: 'ca',
        regionSlug: 'ontario',
        coordinates: { latitude: 43.6532, longitude: -79.3832 },
      }),
    ]);
  });

  it('returns 404 for a disabled region and 400 when the region is missing', async () => {
    await request(app).get('/api/v1/cities').query({ country: 'ca', region: 'quebec' }).expect(404);
    await request(app).get('/api/v1/cities').query({ country: 'ca' }).expect(400);
  });
});

describe('GET /api/v1/locations/resolve', () => {
  const toronto = { country: 'ca', region: 'ontario', city: 'toronto' };

  it('resolves the Toronto location context', async () => {
    const res = await request(app).get('/api/v1/locations/resolve').query(toronto).expect(200);
    expect(res.body.data).toMatchObject({
      country: { code: 'CA', currencyCode: 'CAD' },
      region: { isoCode: 'CA-ON' },
      city: { code: 'CA-ON-TORONTO', timezone: 'America/Toronto' },
      postalCode: null,
    });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('normalises a valid Toronto postal code', async () => {
    const res = await request(app)
      .get('/api/v1/locations/resolve')
      .query({ ...toronto, postalCode: 'm5v2t6' })
      .expect(200);
    expect(res.body.data.postalCode).toBe('M5V 2T6');
  });

  it('rejects a malformed postal code', async () => {
    const res = await request(app)
      .get('/api/v1/locations/resolve')
      .query({ ...toronto, postalCode: '12345' })
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_POSTAL_CODE');
  });

  it('rejects a valid postal code from another city', async () => {
    const res = await request(app)
      .get('/api/v1/locations/resolve')
      .query({ ...toronto, postalCode: 'L5B 1M2' })
      .expect(400);
    expect(res.body.error.code).toBe('POSTAL_CODE_OUTSIDE_CITY');
  });

  it('identifies which level of the hierarchy is unavailable', async () => {
    const res = await request(app)
      .get('/api/v1/locations/resolve')
      .query({ ...toronto, city: 'vancouver' })
      .expect(404);
    expect(res.body.error).toMatchObject({
      code: 'LOCATION_NOT_FOUND',
      details: [expect.objectContaining({ path: 'city' })],
    });
  });

  it('hides a city as soon as its region is disabled', async () => {
    await RegionModel.updateOne({ isoCode: 'CA-ON' }, { enabled: false });
    await request(app).get('/api/v1/locations/resolve').query(toronto).expect(404);
    const countries = await request(app).get('/api/v1/countries').expect(200);
    expect(countries.body.data).toEqual([]);
  });

  it('hides a disabled city', async () => {
    await CityModel.updateOne({ code: 'CA-ON-TORONTO' }, { enabled: false });
    await request(app).get('/api/v1/locations/resolve').query(toronto).expect(404);
  });
});

describe('country isolation (Canada and an activated United States)', () => {
  beforeEach(enableUnitedStatesWithNewYorkCity);

  it('lists both countries, each with its own currency', async () => {
    const res = await request(app).get('/api/v1/countries').expect(200);
    expect(res.body.data.map((c: { code: string; currencyCode: string }) => [c.code, c.currencyCode])).toEqual([
      ['CA', 'CAD'],
      ['US', 'USD'],
    ]);
  });

  it('never mixes regions or cities across countries', async () => {
    const usRegions = await request(app).get('/api/v1/regions').query({ country: 'us' }).expect(200);
    expect(usRegions.body.data.map((r: { isoCode: string }) => r.isoCode)).toEqual(['US-NY']);

    await request(app)
      .get('/api/v1/locations/resolve')
      .query({ country: 'ca', region: 'new-york', city: 'new-york-city' })
      .expect(404);
    await request(app)
      .get('/api/v1/locations/resolve')
      .query({ country: 'us', region: 'ontario', city: 'toronto' })
      .expect(404);
  });

  it('validates postal codes with the format of the selected country', async () => {
    const nyc = { country: 'us', region: 'new-york', city: 'new-york-city' };
    const ok = await request(app)
      .get('/api/v1/locations/resolve')
      .query({ ...nyc, postalCode: '10001' })
      .expect(200);
    expect(ok.body.data).toMatchObject({ postalCode: '10001', country: { currencyCode: 'USD' } });

    const res = await request(app)
      .get('/api/v1/locations/resolve')
      .query({ ...nyc, postalCode: 'M5V 2T6' })
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_POSTAL_CODE');
  });
});

describe('GET /api/v1/locations/tree', () => {
  it('returns the nested available locations', async () => {
    const res = await request(app).get('/api/v1/locations/tree').expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({
        code: 'CA',
        regions: [expect.objectContaining({ code: 'ON', cities: [expect.objectContaining({ slug: 'toronto' })] })],
      }),
    ]);
  });
});
