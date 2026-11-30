import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { SyncRunModel } from '../../src/modules/collection/collection.models';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { type SignedIn, signInAs } from '../helpers/auth';
import { approvedSource, COLLECTOR_AUTH, FEED_URL } from '../helpers/collection';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { torontoDate } from '../helpers/deals';
import { createRetailer } from '../helpers/retail';

const app = createApp();
let superAdmin: SignedIn;
let admin: SignedIn;
let reviewer: SignedIn;
let retailer: { id: string; slug: string; name: string };

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  superAdmin = await signInAs(app, 'super_admin');
  admin = await signInAs(app, 'admin');
  reviewer = await signInAs(app, 'data_reviewer');
  retailer = await createRetailer(app, admin.auth, { name: 'Feed Grocer', enabled: true });
});
afterAll(disconnectTestDatabase);

const sources = (auth: string) => ({
  create: (body: Record<string, unknown>) => request(app).post('/api/v1/admin/sources').set('Authorization', auth).send(body),
  get: (id: string) => request(app).get(`/api/v1/admin/sources/${id}`).set('Authorization', auth),
  patch: (id: string, body: Record<string, unknown>) => request(app).patch(`/api/v1/admin/sources/${id}`).set('Authorization', auth).send(body),
  decide: (id: string, body: Record<string, unknown>) => request(app).post(`/api/v1/admin/sources/${id}/permission`).set('Authorization', auth).send(body),
  enable: (id: string) => request(app).post(`/api/v1/admin/sources/${id}/enable`).set('Authorization', auth),
  disable: (id: string) => request(app).post(`/api/v1/admin/sources/${id}/disable`).set('Authorization', auth),
  run: (id: string) => request(app).post(`/api/v1/admin/sources/${id}/runs`).set('Authorization', auth),
  remove: (id: string) => request(app).delete(`/api/v1/admin/sources/${id}`).set('Authorization', auth),
});

const feed = () => ({ name: 'Weekly offers feed', retailerId: retailer.id, collectionMethod: 'authorized_feed', adapterKey: 'dealshub_feed_v1', endpointUrl: FEED_URL });
const approval = {
  status: 'approved',
  automatedCollectionAllowed: true,
  redistributionAllowed: true,
  termsUrl: 'https://www.example.com/data-agreement',
  termsReviewedAt: torontoDate(-2),
  evidence: 'Signed data agreement allows collection and publication.',
};

describe('sources and their permission records (spec 7–8, 21.8)', () => {
  it('starts pending and disabled, cannot run until approved, and records every decision', async () => {
    const created = await sources(admin.auth).create({ ...feed(), schedule: { cron: '0 6 * * *', timezone: 'America/Toronto' } }).expect(201);
    const id = created.body.data.id;
    expect(created.body.data).toMatchObject({
      enabled: false,
      countryCode: 'CA',
      retailer: { id: retailer.id, name: 'Feed Grocer' },
      permission: { status: 'pending', automatedCollectionAllowed: false, redistributionAllowed: false },
      schedule: { cron: '0 6 * * *', timezone: 'America/Toronto' },
      requestsPerMinute: 6,
    });
    expect(created.body.data.enableProblems).toContain('The permission record is not approved');
    await sources(admin.auth).enable(id).expect(409);
    await sources(admin.auth).run(id).expect(409);

    // Only super admins decide permission; an approval needs evidence and a review date.
    await sources(admin.auth).decide(id, approval).expect(403);
    const missing = await sources(superAdmin.auth).decide(id, { ...approval, evidence: '' }).expect(400);
    expect(missing.body.error.details[0].path).toBe('body.evidence');
    await sources(superAdmin.auth).decide(id, { ...approval, termsReviewedAt: torontoDate(5) }).expect(400);
    const approved = await sources(superAdmin.auth).decide(id, approval).expect(200);
    expect(approved.body.data.permission).toMatchObject({ status: 'approved', termsReviewedAt: torontoDate(-2), decidedBy: { name: expect.any(String) } });
    expect(approved.body.data.enableProblems).toEqual([]);

    const enabled = await sources(admin.auth).enable(id).expect(200);
    expect(enabled.body.data.enabled).toBe(true);
    const actions = (await AuditLogModel.find({ entityType: 'source' }).sort({ createdAt: 1 }).lean()).map((entry) => entry.action);
    expect(actions).toEqual(['source.created', 'source.permission_approved', 'source.enabled']);
  });

  it('never approves website collection behind access restrictions or without a robots.txt review', async () => {
    const id = (await sources(admin.auth).create({ name: 'Website', retailerId: retailer.id, collectionMethod: 'permitted_scraping', endpointUrl: 'https://www.example.com/flyer' }).expect(201)).body.data.id;
    const noRobots = await sources(superAdmin.auth).decide(id, approval).expect(400);
    expect(noRobots.body.error.details[0].path).toBe('body.robotsTxtReviewedAt');
    const restricted = await sources(superAdmin.auth).decide(id, { ...approval, robotsTxtReviewedAt: torontoDate(-1), accessRestrictions: true }).expect(400);
    expect(restricted.body.error.details[0].message).toMatch(/never collected/);
    // Approved, but there is no collector for this website: it still cannot be enabled.
    const approved = await sources(superAdmin.auth).decide(id, { ...approval, robotsTxtReviewedAt: torontoDate(-1) }).expect(200);
    expect(approved.body.data.enableProblems).toEqual(['No collector exists for this source yet']);
    await sources(admin.auth).enable(id).expect(409);
  });

  it('stops collection when the permission is revoked or the source disabled', async () => {
    const source = await approvedSource(app, superAdmin.auth, retailer.id);
    await sources(admin.auth).run(source.id).expect(201);
    await sources(admin.auth).run(source.id).expect(409); // one queued or running run per source
    const claim = await request(app).post('/api/v1/scraping/runs/claim').set('Authorization', COLLECTOR_AUTH).send({ collectorId: 'c1', adapters: ['dealshub_feed_v1'] }).expect(200);
    const runId = claim.body.data.run.id;

    await sources(superAdmin.auth).decide(source.id, { status: 'revoked', notes: 'Agreement ended' }).expect(200);
    const after = (await sources(admin.auth).get(source.id).expect(200)).body.data;
    expect(after).toMatchObject({ enabled: false, permission: { status: 'revoked', automatedCollectionAllowed: false }, activeRun: null });
    expect(await SyncRunModel.findById(runId).lean()).toMatchObject({ status: 'cancelled', errorMessage: 'The permission was revoked' });
    // The collector is told to stop at its next request.
    const stopped = await request(app).post(`/api/v1/scraping/runs/${runId}/heartbeat`).set('Authorization', COLLECTOR_AUTH).expect(409);
    expect(stopped.body.error.context).toEqual({ reason: 'run_not_active' });
    await sources(superAdmin.auth).decide(source.id, { status: 'revoked', notes: 'Again' }).expect(409);
  });

  it('asks for a new permission review when the collection method or address changes', async () => {
    const source = await approvedSource(app, superAdmin.auth, retailer.id);
    const renamed = await sources(admin.auth).patch(source.id, { name: 'Renamed feed', requestsPerMinute: 3 }).expect(200);
    expect(renamed.body.data).toMatchObject({ name: 'Renamed feed', requestsPerMinute: 3, enabled: true, permission: { status: 'approved' } });
    const moved = await sources(admin.auth).patch(source.id, { endpointUrl: 'https://other.example.com/feed.json' }).expect(200);
    expect(moved.body.data).toMatchObject({ enabled: false, permission: { status: 'pending' } });
  });

  it('lets only super admins allow publishing without review, and only for feeds and APIs', async () => {
    const source = await approvedSource(app, superAdmin.auth, retailer.id);
    await sources(admin.auth).patch(source.id, { publishWithoutReview: true }).expect(403);
    const allowed = await sources(superAdmin.auth).patch(source.id, { publishWithoutReview: true }).expect(200);
    expect(allowed.body.data.publishWithoutReview).toBe(true);
    const website = await sources(superAdmin.auth).create({ name: 'Site', retailerId: retailer.id, collectionMethod: 'permitted_scraping', endpointUrl: 'https://www.example.com', publishWithoutReview: true }).expect(400);
    expect(website.body.error.details[0].path).toBe('body.publishWithoutReview');
  });

  it('validates settings, lets reviewers read only, and deletes only sources without history', async () => {
    const invalid = await sources(admin.auth)
      .create({ ...feed(), adapterKey: 'unknown_adapter', schedule: { cron: '* * * * *', timezone: 'Mars/Base' }, requestsPerMinute: 1000 })
      .expect(400);
    expect(invalid.body.error.details.map((detail: { path: string }) => detail.path).sort()).toEqual(['body.adapterKey', 'body.requestsPerMinute', 'body.schedule.cron', 'body.schedule.timezone']);
    await sources(admin.auth).create({ ...feed(), collectionMethod: 'manual' }).expect(400);

    await sources(reviewer.auth).create(feed()).expect(403);
    const draft = await sources(admin.auth).create(feed()).expect(201);
    await sources(reviewer.auth).get(draft.body.data.id).expect(200);
    const options = await request(app).get('/api/v1/admin/sources/options').set('Authorization', reviewer.auth).expect(200);
    expect(options.body.data.adapters).toEqual([expect.objectContaining({ key: 'dealshub_feed_v1' })]);
    await sources(admin.auth).remove(draft.body.data.id).expect(200);

    const used = await approvedSource(app, superAdmin.auth, retailer.id);
    await sources(admin.auth).run(used.id).expect(201);
    await sources(admin.auth).remove(used.id).expect(409);
  });
});
