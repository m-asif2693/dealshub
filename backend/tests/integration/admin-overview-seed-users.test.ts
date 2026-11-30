import request from 'supertest';
import { createApp } from '../../src/app';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { seedPreparedRetailers } from '../../src/database/seeds/seed-retailers';
import { PREPARED_RETAILERS } from '../../src/database/seeds/reference-data/retailers';
import { systemActor } from '../../src/modules/audit/actor';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { SessionModel } from '../../src/modules/auth/session.model';
import { RetailerModel } from '../../src/modules/retailers/retailer.model';
import { UserModel } from '../../src/modules/users/user.model';
import { userService } from '../../src/modules/users/user.service';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { type SignedIn, signIn, signInAs } from '../helpers/auth';
import { createRetailer, createStore, torontoCityId } from '../helpers/retail';

const app = createApp();
let admin: SignedIn;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  admin = await signInAs(app, 'admin');
});
afterAll(disconnectTestDatabase);

describe('GET /api/v1/admin/overview', () => {
  it('reports real counts and recent activity', async () => {
    const retailer = await createRetailer(app, admin.auth, { enabled: true });
    await createRetailer(app, admin.auth, { enabled: false });
    await createStore(app, admin.auth, retailer.id, await torontoCityId());

    const res = await request(app).get('/api/v1/admin/overview').set('Authorization', admin.auth).expect(200);
    expect(res.body.data.retailers).toEqual({ total: 2, enabled: 1, archived: 0 });
    expect(res.body.data.stores).toEqual({ total: 1, enabled: 1, archived: 0 });
    expect(res.body.data.recentActivity.map((entry: { action: string }) => entry.action)).toEqual([
      'store.created',
      'retailer.created',
      'retailer.created',
    ]);
    expect(res.body.data.recentActivity[0].actor).toMatchObject({ id: admin.user._id.toString(), name: admin.user.name, role: 'admin' });
  });

  it('omits the activity feed for roles without audit access', async () => {
    const reviewer = await signInAs(app, 'data_reviewer');
    const res = await request(app).get('/api/v1/admin/overview').set('Authorization', reviewer.auth).expect(200);
    expect(res.body.data.recentActivity).toBeNull();
  });
});

describe('GET /api/v1/admin/audit-logs', () => {
  it('filters by entity and paginates, newest first', async () => {
    const retailer = await createRetailer(app, admin.auth);
    await request(app).patch(`/api/v1/admin/retailers/${retailer.id}`).set('Authorization', admin.auth).send({ name: 'Renamed Grocer' }).expect(200);
    await createRetailer(app, admin.auth);

    const res = await request(app)
      .get('/api/v1/admin/audit-logs')
      .query({ entityType: 'retailer', entityId: retailer.id, pageSize: 1 })
      .set('Authorization', admin.auth)
      .expect(200);
    expect(res.body.meta).toMatchObject({ totalItems: 2, totalPages: 2, hasNextPage: true });
    expect(res.body.data[0]).toMatchObject({
      action: 'retailer.updated',
      entityId: retailer.id,
      previousValue: { name: retailer.name },
      newValue: { name: 'Renamed Grocer' },
    });
    expect(res.body.data[0]).not.toHaveProperty('ipAddress');
  });

  it('is limited to roles with audit access', async () => {
    const reviewer = await signInAs(app, 'data_reviewer');
    await request(app).get('/api/v1/admin/audit-logs').set('Authorization', reviewer.auth).expect(403);
  });

  it('cannot be modified through the model', async () => {
    await createRetailer(app, admin.auth);
    await expect(AuditLogModel.updateMany({}, { action: 'retailer.deleted' })).rejects.toThrow(/append-only/);
    await expect(AuditLogModel.deleteMany({})).rejects.toThrow(/append-only/);
  });
});

describe('GET /api/v1/admin/locations', () => {
  it('includes disabled countries and lists regions that have cities', async () => {
    const res = await request(app).get('/api/v1/admin/locations').set('Authorization', admin.auth).expect(200);
    expect(res.body.data.map((country: { code: string; enabled: boolean }) => [country.code, country.enabled])).toEqual([
      ['CA', true],
      ['US', false],
    ]);
    expect(res.body.data[0].regions).toEqual([
      expect.objectContaining({
        code: 'ON',
        cities: [expect.objectContaining({ name: 'Toronto', enabled: true, postalCodePrefixes: ['M'], timezone: 'America/Toronto' })],
      }),
    ]);
    expect(res.body.data[1].regions).toEqual([]);
  });
});

describe('prepared retailer seed', () => {
  it('creates every prepared retailer disabled, without data source claims, and is idempotent', async () => {
    expect(await seedPreparedRetailers()).toEqual({ inserted: PREPARED_RETAILERS.length, updated: 0, unchanged: 0 });
    const noFrills = await RetailerModel.findOne({ slug: 'no-frills', countryCode: 'CA' }).lean();
    expect(noFrills).toMatchObject({
      name: 'No Frills',
      currencyCode: 'CAD',
      enabled: false,
      integrationStatus: 'not_started',
      logo: null,
      description: null,
      officialFlyerUrl: null,
    });
    const walmartUs = await RetailerModel.findOne({ slug: 'walmart', countryCode: 'US' }).lean();
    expect(walmartUs).toMatchObject({ name: 'Walmart US', currencyCode: 'USD' });

    // Admin edits survive re-seeding.
    await RetailerModel.updateOne({ _id: noFrills!._id }, { enabled: true, name: 'No Frills (edited)' });
    expect(await seedPreparedRetailers()).toEqual({ inserted: 0, updated: 0, unchanged: PREPARED_RETAILERS.length });
    expect(await RetailerModel.findById(noFrills!._id).lean()).toMatchObject({ enabled: true, name: 'No Frills (edited)' });
  });
});

describe('staff accounts (admin:create / admin:set-password)', () => {
  const actor = systemActor('cli:test');

  it('creates a staff account with a policy-checked password and an audit entry', async () => {
    const user = await userService.createStaffUser(
      { name: 'Ops Admin', email: 'Ops@Example.test', role: 'super_admin', password: 'a-long-enough-passphrase' },
      actor,
    );
    expect(user).toMatchObject({ email: 'ops@example.test', role: 'super_admin', status: 'active' });
    await signIn(app, 'ops@example.test', 'a-long-enough-passphrase');
    expect(await AuditLogModel.findOne({ action: 'user.created', entityId: user._id }).lean()).toMatchObject({
      actorUserId: null,
      actorRole: 'system',
      actorLabel: 'cli:test',
      newValue: { name: 'Ops Admin', email: 'ops@example.test', role: 'super_admin', status: 'active' },
    });

    await expect(
      userService.createStaffUser({ name: 'Dup', email: 'ops@example.test', role: 'admin', password: 'a-long-enough-passphrase' }, actor),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      userService.createStaffUser({ name: 'Weak', email: 'weak@example.test', role: 'admin', password: 'short' }, actor),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('updates an existing account, unlocks it and ends its sessions', async () => {
    const user = await userService.createStaffUser(
      { name: 'Reviewer', email: 'reviewer@example.test', role: 'data_reviewer', password: 'first-long-passphrase' },
      actor,
    );
    const session = await signIn(app, user.email, 'first-long-passphrase');
    await UserModel.updateOne({ _id: user._id }, { lockedUntil: new Date(Date.now() + 60_000), failedLoginAttempts: 3 });

    const updated = await userService.updateStaffUser(
      { name: 'Senior Reviewer', email: user.email, role: 'admin', password: 'second-long-passphrase' },
      actor,
    );
    expect(updated).toMatchObject({ name: 'Senior Reviewer', role: 'admin', failedLoginAttempts: 0, lockedUntil: null });
    expect(await SessionModel.countDocuments({ userId: user._id, revokedAt: null })).toBe(0);
    await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${session.accessToken}`).expect(401);
    await signIn(app, user.email, 'second-long-passphrase');
  });

  it('resets a password from the command line', async () => {
    const user = await userService.createStaffUser(
      { name: 'Admin', email: 'reset@example.test', role: 'admin', password: 'original-long-passphrase' },
      actor,
    );
    await userService.setPassword('RESET@example.test', 'replacement-long-passphrase', actor);
    await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'original-long-passphrase' }).expect(401);
    await signIn(app, user.email, 'replacement-long-passphrase');
    await expect(userService.setPassword('missing@example.test', 'replacement-long-passphrase', actor)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
