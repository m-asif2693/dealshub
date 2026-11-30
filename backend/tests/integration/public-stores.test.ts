import request from 'supertest';
import { createApp } from '../../src/app';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { CityModel } from '../../src/modules/cities/city.model';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { type SignedIn, signInAs } from '../helpers/auth';
import { enableUnitedStatesWithNewYorkCity } from '../helpers/fixtures';
import { createRetailer, createStore, torontoCityId, VERIFIED_WEEKDAY_HOURS } from '../helpers/retail';

const app = createApp();
const TORONTO = { country: 'ca', region: 'ontario', city: 'toronto' };
let admin: SignedIn;
let toronto: string;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  admin = await signInAs(app, 'admin');
  toronto = await torontoCityId();
});
afterAll(disconnectTestDatabase);

const listStores = (query: Record<string, string | number> = {}) => request(app).get('/api/v1/stores').query({ ...TORONTO, ...query });

describe('GET /api/v1/stores', () => {
  it('returns only stores whose store, retailer and city are all live', async () => {
    const live = await createRetailer(app, admin.auth, { name: 'Live Grocer', enabled: true });
    const disabled = await createRetailer(app, admin.auth, { name: 'Hidden Grocer', enabled: false });
    const archived = await createRetailer(app, admin.auth, { name: 'Retired Grocer', enabled: true });

    await createStore(app, admin.auth, live.id, toronto, { name: 'Live Grocer Downtown', hours: VERIFIED_WEEKDAY_HOURS });
    await createStore(app, admin.auth, live.id, toronto, { name: 'Live Grocer Disabled Branch', enabled: false });
    const retiredStore = await createStore(app, admin.auth, live.id, toronto, { name: 'Live Grocer Closed Branch' });
    await request(app).post(`/api/v1/admin/stores/${retiredStore.id}/archive`).set('Authorization', admin.auth).expect(200);
    await createStore(app, admin.auth, disabled.id, toronto, { name: 'Hidden Grocer Store' });
    await createStore(app, admin.auth, archived.id, toronto, { name: 'Retired Grocer Store' });
    await request(app).post(`/api/v1/admin/retailers/${archived.id}/archive`).set('Authorization', admin.auth).expect(200);

    const res = await listStores().expect(200);
    expect(res.headers['cache-control']).toMatch(/^public, max-age=60/);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toMatchObject({ totalItems: 1, page: 1 });
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      slug: 'live-grocer-downtown',
      name: 'Live Grocer Downtown',
      path: '/ca/ontario/toronto/stores/live-grocer-downtown',
      retailer: {
        id: live.id,
        slug: 'live-grocer',
        name: 'Live Grocer',
        logoUrl: null,
        websiteUrl: 'https://www.example.com/',
        officialFlyerUrl: null,
      },
      address: {
        line1: expect.any(String),
        line2: null,
        postalCode: 'M5V 2T6',
        city: 'Toronto',
        regionCode: 'ON',
        countryCode: 'CA',
        formatted: expect.stringMatching(/, Toronto, ON M5V 2T6$/),
      },
      coordinates: { latitude: 43.6426, longitude: -79.3871 },
      timezone: 'America/Toronto',
      hours: { periods: VERIFIED_WEEKDAY_HOURS.periods, verifiedAt: expect.any(String) },
      phone: { e164: '+14165550123', display: '(416) 555-0123' },
      websiteUrl: null,
    });
    // No internal fields leak.
    expect(res.body.data[0]).not.toHaveProperty('externalStoreId');
    expect(res.body.data[0]).not.toHaveProperty('createdBy');
  });

  it('hides opening hours that have not been verified', async () => {
    const retailer = await createRetailer(app, admin.auth);
    await createStore(app, admin.auth, retailer.id, toronto, {
      hours: { verified: false, periods: VERIFIED_WEEKDAY_HOURS.periods },
    });
    const res = await listStores().expect(200);
    expect(res.body.data[0].hours).toBeNull();
  });

  it('filters by retailer and paginates', async () => {
    const a = await createRetailer(app, admin.auth, { name: 'Alpha Grocer' });
    const b = await createRetailer(app, admin.auth, { name: 'Beta Grocer' });
    for (const name of ['Alpha One', 'Alpha Two', 'Alpha Three']) await createStore(app, admin.auth, a.id, toronto, { name });
    await createStore(app, admin.auth, b.id, toronto, { name: 'Beta One' });

    const page = await listStores({ pageSize: 2, page: 2 }).expect(200);
    expect(page.body.meta).toMatchObject({ page: 2, pageSize: 2, totalItems: 4, totalPages: 2, hasNextPage: false });
    expect(page.body.data.map((s: { name: string }) => s.name)).toEqual(['Alpha Two', 'Beta One']);

    const filtered = await listStores({ retailer: 'beta-grocer' }).expect(200);
    expect(filtered.body.data.map((s: { name: string }) => s.name)).toEqual(['Beta One']);
    expect((await listStores({ retailer: 'unknown-grocer' }).expect(200)).body.data).toEqual([]);
  });

  it('requires an available location and never mixes countries', async () => {
    await listStores({ city: 'mississauga' }).expect(404);
    await request(app).get('/api/v1/stores').expect(400);

    await enableUnitedStatesWithNewYorkCity();
    const us = await createRetailer(app, admin.auth, { name: 'Empire Grocer', countryCode: 'US' });
    const newYork = await CityModel.findOne({ code: 'US-NY-NEW-YORK-CITY' }).lean();
    await createStore(app, admin.auth, us.id, newYork!._id.toString(), {
      name: 'Empire Grocer Midtown',
      address: { line1: '350 5th Ave', postalCode: '10118' },
      coordinates: { latitude: 40.7484, longitude: -73.9857 },
      phone: '212-555-0100',
    });
    expect((await listStores().expect(200)).body.data).toEqual([]);
    const ny = await request(app).get('/api/v1/stores').query({ country: 'us', region: 'new-york', city: 'new-york-city' }).expect(200);
    expect(ny.body.data[0]).toMatchObject({ name: 'Empire Grocer Midtown', address: { postalCode: '10118', countryCode: 'US' } });
  });
});

describe('GET /api/v1/stores/:storeSlug', () => {
  it('returns a visible store and 404s for hidden or unknown ones', async () => {
    const retailer = await createRetailer(app, admin.auth);
    const store = await createStore(app, admin.auth, retailer.id, toronto, { name: 'Harbourfront' });
    const res = await request(app).get('/api/v1/stores/harbourfront').query(TORONTO).expect(200);
    expect(res.body.data).toMatchObject({ id: store.id, name: 'Harbourfront' });

    await request(app).patch(`/api/v1/admin/stores/${store.id}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    await request(app).get('/api/v1/stores/harbourfront').query(TORONTO).expect(404);
    await request(app).get('/api/v1/stores/does-not-exist').query(TORONTO).expect(404);
  });
});

describe('GET /api/v1/retailers', () => {
  it('lists retailers with visible stores in the city, with store counts', async () => {
    const withStores = await createRetailer(app, admin.auth, { name: 'Busy Grocer' });
    await createRetailer(app, admin.auth, { name: 'Empty Grocer' });
    await createStore(app, admin.auth, withStores.id, toronto);
    await createStore(app, admin.auth, withStores.id, toronto);
    await createStore(app, admin.auth, withStores.id, toronto, { enabled: false });

    const res = await request(app).get('/api/v1/retailers').query(TORONTO).expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ id: withStores.id, name: 'Busy Grocer', storeCount: 2, currencyCode: 'CAD', logoUrl: null }),
    ]);
  });

  it('returns an enabled retailer by slug and hides disabled ones', async () => {
    await createRetailer(app, admin.auth, { name: 'Open Grocer', enabled: true });
    await createRetailer(app, admin.auth, { name: 'Closed Grocer', enabled: false });
    const res = await request(app).get('/api/v1/retailers/open-grocer').query({ country: 'ca' }).expect(200);
    expect(res.body.data).toMatchObject({ name: 'Open Grocer', countryCode: 'CA' });
    await request(app).get('/api/v1/retailers/closed-grocer').query({ country: 'ca' }).expect(404);
    await request(app).get('/api/v1/retailers/open-grocer').query({ country: 'us' }).expect(404);
  });
});
