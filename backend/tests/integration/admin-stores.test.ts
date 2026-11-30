import request from 'supertest';
import { createApp } from '../../src/app';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { CityModel } from '../../src/modules/cities/city.model';
import { StoreModel } from '../../src/modules/stores/store.model';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { type SignedIn, signInAs } from '../helpers/auth';
import { enableUnitedStatesWithNewYorkCity } from '../helpers/fixtures';
import { createRetailer, createStore, storePayload, torontoCityId, VERIFIED_WEEKDAY_HOURS } from '../helpers/retail';

const app = createApp();
let admin: SignedIn;
let toronto: string;
let retailerId: string;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  admin = await signInAs(app, 'admin');
  toronto = await torontoCityId();
  retailerId = (await createRetailer(app, admin.auth, { name: 'Queen Street Grocer' })).id;
});
afterAll(disconnectTestDatabase);

const post = (body: Record<string, unknown>) => request(app).post('/api/v1/admin/stores').set('Authorization', admin.auth).send(body);
const patch = (id: string, body: Record<string, unknown>) =>
  request(app).patch(`/api/v1/admin/stores/${id}`).set('Authorization', admin.auth).send(body);

describe('creating stores', () => {
  it('derives country and region from the city and normalises address data', async () => {
    const res = await post(
      storePayload(retailerId, toronto, {
        name: 'Queen Street Grocer - King West',
        address: { line1: '100 King St W', line2: '', postalCode: 'm5x1a9' },
        phone: '(416) 555-0199',
        hours: VERIFIED_WEEKDAY_HOURS,
        externalStoreId: '1234',
      }),
    ).expect(201);

    expect(res.body.data).toMatchObject({
      name: 'Queen Street Grocer - King West',
      slug: 'queen-street-grocer-king-west',
      retailer: { id: retailerId, name: 'Queen Street Grocer' },
      country: { code: 'CA', name: 'Canada' },
      region: { code: 'ON', name: 'Ontario' },
      city: { slug: 'toronto', name: 'Toronto', enabled: true },
      address: { line1: '100 King St W', line2: null, postalCode: 'M5X 1A9' },
      coordinates: { latitude: 43.6426, longitude: -79.3871 },
      timezone: 'America/Toronto',
      phone: '+14165550199',
      externalStoreId: '1234',
      enabled: true,
      publiclyVisible: true,
      publicPath: '/ca/ontario/toronto/stores/queen-street-grocer-king-west',
      hours: { verified: true, verifiedAt: expect.any(String) },
    });
    expect(res.body.data.hours.periods[0]).toEqual({ day: 'monday', opens: '08:00', closes: '22:00' });

    const stored = await StoreModel.findById(res.body.data.id).lean();
    expect(stored?.location).toEqual({ type: 'Point', coordinates: [-79.3871, 43.6426] });
    expect(stored?.hours?.verifiedBy?.toString()).toBe(admin.user._id.toString());
    expect(await AuditLogModel.countDocuments({ action: 'store.created', entityId: res.body.data.id })).toBe(1);
  });

  it('rejects postal codes that are malformed or outside the city', async () => {
    const malformed = await post(storePayload(retailerId, toronto, { address: { line1: '1 Main St', postalCode: '12345' } })).expect(400);
    expect(malformed.body.error.details).toEqual([expect.objectContaining({ path: 'body.address.postalCode', message: expect.stringMatching(/valid Canadian postal code/) })]);

    const ottawa = await post(storePayload(retailerId, toronto, { address: { line1: '1 Main St', postalCode: 'K1A 0B1' } })).expect(400);
    expect(ottawa.body.error.details[0].message).toBe('K1A 0B1 is not a postal code in Toronto');
  });

  it('catches coordinates that are far from the city (e.g. swapped latitude/longitude)', async () => {
    const swapped = await post(storePayload(retailerId, toronto, { coordinates: { latitude: -79.3871, longitude: 43.6426 } })).expect(400);
    expect(swapped.body.error.details[0]).toEqual(
      expect.objectContaining({ path: 'body.coordinates', message: expect.stringMatching(/km from Toronto/) }),
    );
    const outOfRange = await post(storePayload(retailerId, toronto, { coordinates: { latitude: 95, longitude: 0 } })).expect(400);
    expect(outOfRange.body.error.details[0].path).toBe('body.coordinates.latitude');
    await post(storePayload(retailerId, toronto, { coordinates: null })).expect(201);
  });

  it('validates phone numbers, time zones and opening hours', async () => {
    const phone = await post(storePayload(retailerId, toronto, { phone: '555-0123' })).expect(400);
    expect(phone.body.error.details[0].path).toBe('body.phone');

    const zone = await post(storePayload(retailerId, toronto, { timezone: 'Mars/Olympus_Mons' })).expect(400);
    expect(zone.body.error.details[0].path).toBe('body.timezone');

    const overlap = await post(
      storePayload(retailerId, toronto, {
        hours: { verified: false, periods: [{ day: 'monday', opens: '08:00', closes: '14:00' }, { day: 'monday', opens: '12:00', closes: '20:00' }] },
      }),
    ).expect(400);
    expect(overlap.body.error.details[0]).toEqual(expect.objectContaining({ path: 'body.hours.periods', message: 'Monday: opening periods overlap' }));

    const badTime = await post(
      storePayload(retailerId, toronto, { hours: { verified: false, periods: [{ day: 'monday', opens: '8am', closes: '22:00' }] } }),
    ).expect(400);
    expect(badTime.body.error.details[0].path).toBe('body.hours.periods.0.opens');

    const verifiedEmpty = await post(storePayload(retailerId, toronto, { hours: { verified: true, periods: [] } })).expect(400);
    expect(verifiedEmpty.body.error.details[0].message).toMatch(/before marking them as verified/);
  });

  it('only assigns stores to a city in the retailer country', async () => {
    await enableUnitedStatesWithNewYorkCity();
    const newYork = await CityModel.findOne({ code: 'US-NY-NEW-YORK-CITY' }).lean();
    const res = await post(storePayload(retailerId, newYork!._id.toString(), { address: { line1: '1 Main St', postalCode: '10001' } })).expect(400);
    expect(res.body.error.details[0]).toEqual(
      expect.objectContaining({ path: 'body.cityId', message: expect.stringMatching(/New York City is in United States/) }),
    );
  });

  it('rejects unknown retailers and cities, archived retailers and client-supplied hierarchy ids', async () => {
    const unknownRetailer = await post(storePayload('64b7f0c2a1b2c3d4e5f60718', toronto)).expect(400);
    expect(unknownRetailer.body.error.details[0].path).toBe('body.retailerId');
    const unknownCity = await post(storePayload(retailerId, '64b7f0c2a1b2c3d4e5f60718')).expect(400);
    expect(unknownCity.body.error.details[0].path).toBe('body.cityId');
    await post({ ...storePayload(retailerId, toronto), countryId: '64b7f0c2a1b2c3d4e5f60718' }).expect(400);

    await request(app).post(`/api/v1/admin/retailers/${retailerId}/archive`).set('Authorization', admin.auth).expect(200);
    const archived = await post(storePayload(retailerId, toronto)).expect(400);
    expect(archived.body.error.details[0].message).toMatch(/archived/);
  });

  it('keeps slugs unique per city and store numbers unique per retailer', async () => {
    await createStore(app, admin.auth, retailerId, toronto, { name: 'Downtown', externalStoreId: '77' });
    const slug = await post(storePayload(retailerId, toronto, { name: 'Downtown!' })).expect(400);
    expect(slug.body.error.details[0]).toEqual(expect.objectContaining({ path: 'body.slug', message: expect.stringContaining('Toronto') }));
    const number = await post(storePayload(retailerId, toronto, { name: 'Uptown', externalStoreId: '77' })).expect(400);
    expect(number.body.error.details[0].path).toBe('body.externalStoreId');

    const otherRetailer = await createRetailer(app, admin.auth);
    await createStore(app, admin.auth, otherRetailer.id, toronto, { name: 'Midtown', externalStoreId: '77' });
  });

  it('is forbidden for data reviewers', async () => {
    const reviewer = await signInAs(app, 'data_reviewer');
    await request(app).post('/api/v1/admin/stores').set('Authorization', reviewer.auth).send(storePayload(retailerId, toronto)).expect(403);
    await request(app).get('/api/v1/admin/stores').set('Authorization', reviewer.auth).expect(200);
  });
});

describe('editing stores', () => {
  it('keeps the original verification date while verified hours are unchanged', async () => {
    const store = await createStore(app, admin.auth, retailerId, toronto, { hours: VERIFIED_WEEKDAY_HOURS });
    const first = (await StoreModel.findById(store.id).lean())!.hours!.verifiedAt!;

    await patch(store.id, { phone: '416-555-0100', hours: VERIFIED_WEEKDAY_HOURS }).expect(200);
    expect((await StoreModel.findById(store.id).lean())!.hours!.verifiedAt!.getTime()).toBe(first.getTime());

    const changed = { verified: true, periods: [{ day: 'monday', opens: '07:00', closes: '23:00' }] };
    await patch(store.id, { hours: changed }).expect(200);
    expect((await StoreModel.findById(store.id).lean())!.hours!.verifiedAt!.getTime()).toBeGreaterThanOrEqual(first.getTime());
    expect((await StoreModel.findById(store.id).lean())!.hours!.periods).toEqual([{ day: 'monday', opens: '07:00', closes: '23:00' }]);

    const unverified = await patch(store.id, { hours: { ...changed, verified: false } }).expect(200);
    expect(unverified.body.data.hours).toMatchObject({ verified: false, verifiedAt: null });
  });

  it('updates the address with the same postal code rules and audits the diff', async () => {
    const store = await createStore(app, admin.auth, retailerId, toronto);
    await patch(store.id, { address: { line1: '200 Front St W', postalCode: 'H2X 1Y4' } }).expect(400);
    const res = await patch(store.id, { address: { line1: '200 Front St W', postalCode: 'M5V 3K2' } }).expect(200);
    expect(res.body.data.address).toEqual({ line1: '200 Front St W', line2: null, postalCode: 'M5V 3K2' });
    const audit = await AuditLogModel.findOne({ action: 'store.updated', entityId: store.id }).lean();
    // Only what changed, labelled with the store's name.
    expect(Object.keys(audit!.newValue!)).toEqual(['name', 'address']);
    expect(audit!.newValue!.name).toBe(audit!.previousValue!.name);
  });

  it('enables, disables, archives and restores', async () => {
    const store = await createStore(app, admin.auth, retailerId, toronto);
    expect((await patch(store.id, { enabled: false }).expect(200)).body.data).toMatchObject({ enabled: false, publiclyVisible: false });

    const archived = await request(app).post(`/api/v1/admin/stores/${store.id}/archive`).set('Authorization', admin.auth).expect(200);
    expect(archived.body.data).toMatchObject({ archived: true, enabled: false });
    const blocked = await patch(store.id, { enabled: true }).expect(409);
    expect(blocked.body.error.message).toMatch(/Restore the store first/);

    await request(app).post(`/api/v1/admin/stores/${store.id}/restore`).set('Authorization', admin.auth).expect(200);
    expect((await patch(store.id, { enabled: true }).expect(200)).body.data).toMatchObject({ enabled: true, archived: false, publiclyVisible: true });
  });

  it('requires at least one field and rejects unknown fields', async () => {
    const store = await createStore(app, admin.auth, retailerId, toronto);
    await patch(store.id, {}).expect(400);
    await patch(store.id, { regionId: '64b7f0c2a1b2c3d4e5f60718' }).expect(400);
  });
});

describe('listing stores (admin)', () => {
  it('filters by retailer, city, search text and archive status', async () => {
    const other = await createRetailer(app, admin.auth, { name: 'Other Grocer' });
    await createStore(app, admin.auth, retailerId, toronto, { name: 'Alpha Store' });
    const archived = await createStore(app, admin.auth, retailerId, toronto, { name: 'Beta Store' });
    await createStore(app, admin.auth, other.id, toronto, { name: 'Alpha Other' });
    await request(app).post(`/api/v1/admin/stores/${archived.id}/archive`).set('Authorization', admin.auth).expect(200);

    const list = (query: Record<string, string>) =>
      request(app).get('/api/v1/admin/stores').query(query).set('Authorization', admin.auth).expect(200);
    expect((await list({ retailerId })).body.data.map((s: { name: string }) => s.name)).toEqual(['Alpha Store']);
    expect((await list({ q: 'alpha' })).body.data.map((s: { name: string }) => s.name)).toEqual(['Alpha Other', 'Alpha Store']);
    expect((await list({ status: 'archived' })).body.data.map((s: { name: string }) => s.name)).toEqual(['Beta Store']);
    expect((await list({ cityId: toronto, status: 'all' })).body.meta.totalItems).toBe(3);
  });
});
