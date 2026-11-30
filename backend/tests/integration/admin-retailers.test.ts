import sharp from 'sharp';
import request from 'supertest';
import { createApp } from '../../src/app';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { RetailerModel } from '../../src/modules/retailers/retailer.model';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { type SignedIn, signInAs } from '../helpers/auth';
import { createRetailer, createStore, retailerPayload, torontoCityId } from '../helpers/retail';

const app = createApp();
let admin: SignedIn;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  admin = await signInAs(app, 'admin');
});
afterAll(disconnectTestDatabase);

describe('admin retailer access control', () => {
  it('requires authentication and an admin role', async () => {
    await request(app).get('/api/v1/admin/retailers').expect(401);
    const shopper = await signInAs(app, 'user');
    const forbidden = await request(app).get('/api/v1/admin/retailers').set('Authorization', shopper.auth).expect(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('lets data reviewers read but not change retailers', async () => {
    const reviewer = await signInAs(app, 'data_reviewer');
    await request(app).get('/api/v1/admin/retailers').set('Authorization', reviewer.auth).expect(200);
    await request(app).post('/api/v1/admin/retailers').set('Authorization', reviewer.auth).send(retailerPayload()).expect(403);
  });

  it('never caches admin responses', async () => {
    const res = await request(app).get('/api/v1/admin/retailers').set('Authorization', admin.auth).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('creating and editing retailers', () => {
  it('creates a retailer with country-derived currency and an automatic slug', async () => {
    const res = await request(app)
      .post('/api/v1/admin/retailers')
      .set('Authorization', admin.auth)
      .send({
        name: "Fresh & Co's Market",
        countryCode: 'ca',
        websiteUrl: 'https://www.example.com',
        officialFlyerUrl: '',
        description: '  Independent grocer  ',
      })
      .expect(201);

    expect(res.body.data).toMatchObject({
      name: "Fresh & Co's Market",
      slug: 'fresh-and-co-s-market',
      country: { code: 'CA', name: 'Canada', enabled: true },
      currencyCode: 'CAD',
      description: 'Independent grocer',
      websiteUrl: 'https://www.example.com/',
      officialFlyerUrl: null,
      integrationStatus: 'not_started',
      enabled: false,
      archived: false,
      storeCount: 0,
      logo: null,
    });
    const audit = await AuditLogModel.findOne({ action: 'retailer.created' }).lean();
    expect(audit).toMatchObject({
      entityType: 'retailer',
      actorRole: 'admin',
      previousValue: null,
      newValue: expect.objectContaining({ name: "Fresh & Co's Market", currencyCode: 'CAD' }),
    });
    expect(audit?.actorUserId?.toString()).toBe(admin.user._id.toString());
  });

  it('never accepts currency or integration claims from the client', async () => {
    const currency = await request(app)
      .post('/api/v1/admin/retailers')
      .set('Authorization', admin.auth)
      .send(retailerPayload({ currencyCode: 'USD' }))
      .expect(400);
    expect(currency.body.error.code).toBe('VALIDATION_ERROR');

    const integrated = await request(app)
      .post('/api/v1/admin/retailers')
      .set('Authorization', admin.auth)
      .send(retailerPayload({ integrationStatus: 'integrated' }))
      .expect(400);
    expect(integrated.body.error.details[0]).toEqual(
      expect.objectContaining({ path: 'body.integrationStatus', message: expect.stringMatching(/set automatically/) }),
    );
  });

  it('validates names, URLs and countries', async () => {
    const res = await request(app)
      .post('/api/v1/admin/retailers')
      .set('Authorization', admin.auth)
      .send({ name: 'A', countryCode: 'Canada', websiteUrl: 'javascript:alert(1)' })
      .expect(400);
    expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(['body.countryCode', 'body.name', 'body.websiteUrl']);

    const unknownCountry = await request(app)
      .post('/api/v1/admin/retailers')
      .set('Authorization', admin.auth)
      .send(retailerPayload({ countryCode: 'ZZ' }))
      .expect(400);
    expect(unknownCountry.body.error.details).toEqual([expect.objectContaining({ path: 'body.countryCode' })]);

    const local = await request(app)
      .post('/api/v1/admin/retailers')
      .set('Authorization', admin.auth)
      .send(retailerPayload({ websiteUrl: 'http://localhost:4000/admin' }))
      .expect(400);
    expect(local.body.error.details).toEqual([expect.objectContaining({ path: 'body.websiteUrl' })]);
  });

  it('allows the same slug in different countries but not twice in one country', async () => {
    await createRetailer(app, admin.auth, { name: 'Corner Market', countryCode: 'CA' });
    const duplicate = await request(app)
      .post('/api/v1/admin/retailers')
      .set('Authorization', admin.auth)
      .send(retailerPayload({ name: 'Corner  Market!', countryCode: 'CA' }))
      .expect(400);
    expect(duplicate.body.error.details[0]).toEqual(
      expect.objectContaining({ path: 'body.slug', message: expect.stringContaining('Canada') }),
    );
    await createRetailer(app, admin.auth, { name: 'Corner Market', countryCode: 'US' });
  });

  it('updates fields, records only what changed and blocks enabling archived retailers', async () => {
    const retailer = await createRetailer(app, admin.auth, { enabled: false });
    const res = await request(app)
      .patch(`/api/v1/admin/retailers/${retailer.id}`)
      .set('Authorization', admin.auth)
      .send({ integrationStatus: 'evaluating', integrationNotes: 'Asked for API access', enabled: true })
      .expect(200);
    expect(res.body.data).toMatchObject({ integrationStatus: 'evaluating', enabled: true });

    const audit = await AuditLogModel.findOne({ action: 'retailer.updated' }).lean();
    // Only what changed, labelled with the retailer's name.
    expect(audit?.previousValue).toEqual({ name: retailer.name, integrationStatus: 'not_started', integrationNotes: null, enabled: false });
    expect(audit?.newValue).toEqual({ name: retailer.name, integrationStatus: 'evaluating', integrationNotes: 'Asked for API access', enabled: true });

    await request(app).post(`/api/v1/admin/retailers/${retailer.id}/archive`).set('Authorization', admin.auth).expect(200);
    const blocked = await request(app)
      .patch(`/api/v1/admin/retailers/${retailer.id}`)
      .set('Authorization', admin.auth)
      .send({ enabled: true })
      .expect(409);
    expect(blocked.body.error.message).toMatch(/Restore the retailer first/);
  });

  it('only lets the country change while the retailer has no stores', async () => {
    const retailer = await createRetailer(app, admin.auth);
    const moved = await request(app)
      .patch(`/api/v1/admin/retailers/${retailer.id}`)
      .set('Authorization', admin.auth)
      .send({ countryCode: 'US' })
      .expect(200);
    expect(moved.body.data).toMatchObject({ country: { code: 'US' }, currencyCode: 'USD' });

    await request(app).patch(`/api/v1/admin/retailers/${retailer.id}`).set('Authorization', admin.auth).send({ countryCode: 'CA' }).expect(200);
    await createStore(app, admin.auth, retailer.id, await torontoCityId());
    const blocked = await request(app)
      .patch(`/api/v1/admin/retailers/${retailer.id}`)
      .set('Authorization', admin.auth)
      .send({ countryCode: 'US' })
      .expect(400);
    expect(blocked.body.error.details[0].path).toBe('body.countryCode');
  });

  it('returns 404 for unknown retailers and 400 for malformed ids', async () => {
    await request(app).get('/api/v1/admin/retailers/64b7f0c2a1b2c3d4e5f60718').set('Authorization', admin.auth).expect(404);
    await request(app).get('/api/v1/admin/retailers/not-an-id').set('Authorization', admin.auth).expect(400);
  });
});

describe('listing retailers (admin)', () => {
  it('filters by search text, country, status and enabled flag, with store counts', async () => {
    const alpha = await createRetailer(app, admin.auth, { name: 'Alpha Foods', enabled: true });
    await createRetailer(app, admin.auth, { name: 'Beta Market', enabled: false });
    await createRetailer(app, admin.auth, { name: 'Alpha USA', countryCode: 'US' });
    const archived = await createRetailer(app, admin.auth, { name: 'Gamma Grocers' });
    await request(app).post(`/api/v1/admin/retailers/${archived.id}/archive`).set('Authorization', admin.auth).expect(200);
    await createStore(app, admin.auth, alpha.id, await torontoCityId());

    const list = (query: Record<string, string>) =>
      request(app).get('/api/v1/admin/retailers').query(query).set('Authorization', admin.auth).expect(200);

    const search = await list({ q: 'alpha' });
    expect(search.body.data.map((r: { name: string }) => r.name)).toEqual(['Alpha Foods', 'Alpha USA']);
    expect(search.body.data[0].storeCount).toBe(1);
    expect(search.body.meta).toMatchObject({ page: 1, totalItems: 2 });

    expect((await list({ country: 'US' })).body.data.map((r: { name: string }) => r.name)).toEqual(['Alpha USA']);
    expect((await list({ status: 'archived' })).body.data.map((r: { name: string }) => r.name)).toEqual(['Gamma Grocers']);
    expect((await list({ enabled: 'false' })).body.data.map((r: { name: string }) => r.name)).toEqual(['Beta Market']);
    await request(app).get('/api/v1/admin/retailers').query({ q: '(.*' }).set('Authorization', admin.auth).expect(200);
  });
});

describe('archiving, restoring and deleting', () => {
  it('archives (disabling) and restores (still disabled) with audit entries', async () => {
    const retailer = await createRetailer(app, admin.auth, { enabled: true });
    const archived = await request(app).post(`/api/v1/admin/retailers/${retailer.id}/archive`).set('Authorization', admin.auth).expect(200);
    expect(archived.body.data).toMatchObject({ archived: true, enabled: false, archivedAt: expect.any(String) });
    const restored = await request(app).post(`/api/v1/admin/retailers/${retailer.id}/restore`).set('Authorization', admin.auth).expect(200);
    expect(restored.body.data).toMatchObject({ archived: false, enabled: false });
    expect(await AuditLogModel.countDocuments({ action: 'retailer.archived' })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'retailer.restored' })).toBe(1);
  });

  it('deletes retailers without stores and refuses when stores exist', async () => {
    const empty = await createRetailer(app, admin.auth);
    await request(app).delete(`/api/v1/admin/retailers/${empty.id}`).set('Authorization', admin.auth).expect(200);
    expect(await RetailerModel.exists({ _id: empty.id })).toBeNull();
    expect(await AuditLogModel.findOne({ action: 'retailer.deleted' }).lean()).toMatchObject({
      previousValue: expect.objectContaining({ name: empty.name }),
      newValue: null,
    });

    const withStore = await createRetailer(app, admin.auth);
    await createStore(app, admin.auth, withStore.id, await torontoCityId());
    const refused = await request(app).delete(`/api/v1/admin/retailers/${withStore.id}`).set('Authorization', admin.auth).expect(409);
    expect(refused.body.error.message).toMatch(/1 store and cannot be deleted\. Archive it instead/);
  });
});

describe('retailer logos', () => {
  const png = () => sharp({ create: { width: 800, height: 400, channels: 4, background: '#1f7a46' } }).png().toBuffer();

  it('requires a recorded permission to display the logo', async () => {
    const retailer = await createRetailer(app, admin.auth);
    const res = await request(app)
      .post(`/api/v1/admin/retailers/${retailer.id}/logo`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'retailer_provided')
      .attach('logo', await png(), { filename: 'logo.png', contentType: 'image/png' })
      .expect(400);
    expect(res.body.error.details).toEqual([expect.objectContaining({ path: 'body.permissionConfirmed' })]);
  });

  it('re-encodes the upload, serves it and replaces/removes it with audit entries', async () => {
    const retailer = await createRetailer(app, admin.auth);
    const uploaded = await request(app)
      .post(`/api/v1/admin/retailers/${retailer.id}/logo`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'brand_guidelines')
      .field('permissionNotes', 'Brand portal, approved for comparison sites')
      .field('permissionConfirmed', 'true')
      .attach('logo', await png(), { filename: 'logo.png', contentType: 'image/png' })
      .expect(200);
    const logo = uploaded.body.data.logo;
    expect(logo).toMatchObject({ width: 512, height: 256, permissionBasis: 'brand_guidelines', url: expect.stringMatching(/^\/api\/v1\/media\/retailer-logos\/[0-9a-f-]{36}\.webp$/) });

    const served = await request(app).get(logo.url).expect(200);
    expect(served.headers['content-type']).toBe('image/webp');
    expect(served.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(served.headers['x-content-type-options']).toBe('nosniff');

    const replaced = await request(app)
      .post(`/api/v1/admin/retailers/${retailer.id}/logo`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'retailer_provided')
      .field('permissionConfirmed', 'true')
      .attach('logo', await png(), { filename: 'logo.png', contentType: 'image/png' })
      .expect(200);
    expect(replaced.body.data.logo.url).not.toBe(logo.url);
    await request(app).get(logo.url).expect(404);

    const removed = await request(app).delete(`/api/v1/admin/retailers/${retailer.id}/logo`).set('Authorization', admin.auth).expect(200);
    expect(removed.body.data.logo).toBeNull();
    await request(app).get(replaced.body.data.logo.url).expect(404);
    expect(await AuditLogModel.countDocuments({ action: 'retailer.logo_uploaded' })).toBe(2);
    expect(await AuditLogModel.countDocuments({ action: 'retailer.logo_removed' })).toBe(1);
  });

  it('rejects non-images, oversized files and missing files', async () => {
    const retailer = await createRetailer(app, admin.auth);
    const upload = () =>
      request(app)
        .post(`/api/v1/admin/retailers/${retailer.id}/logo`)
        .set('Authorization', admin.auth)
        .field('permissionBasis', 'licensed')
        .field('permissionConfirmed', 'true');

    const svg = await upload()
      .attach('logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), {
        filename: 'logo.png',
        contentType: 'image/png',
      })
      .expect(415);
    expect(svg.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const huge = await upload()
      .attach('logo', Buffer.alloc(2 * 1024 * 1024 + 10, 1), { filename: 'big.png', contentType: 'image/png' })
      .expect(413);
    expect(huge.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    const missing = await upload().expect(400);
    expect(missing.body.error.details).toEqual([expect.objectContaining({ path: 'logo' })]);
  });

  it('does not serve arbitrary paths from the media route', async () => {
    await request(app).get('/api/v1/media/retailer-logos/..%2F..%2Fpackage.json').expect(404);
    await request(app).get('/api/v1/media/other/file.webp').expect(404);
  });
});
