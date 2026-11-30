import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { IngestionRejectionModel, SyncRunModel } from '../../src/modules/collection/collection.models';
import { collectionService } from '../../src/modules/collection/collection.service';
import { DealModel, PriceObservationModel } from '../../src/modules/deals/deal.model';
import { FlyerModel } from '../../src/modules/flyers/flyer.model';
import { dealService } from '../../src/modules/deals/deal.service';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { SourceModel } from '../../src/modules/sources/source.model';
import { type SignedIn, signInAs } from '../helpers/auth';
import {
  approvedSource,
  claimedRun,
  COLLECTOR_AUTH,
  type CollectionWorld,
  collectionWorld,
  completeRun,
  offer,
  sendRecords,
} from '../helpers/collection';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { torontoDate } from '../helpers/deals';

const app = createApp();
let superAdmin: SignedIn;
let world: CollectionWorld;
let source: { id: string; name: string };

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  superAdmin = await signInAs(app, 'super_admin');
  world = await collectionWorld(app, superAdmin.auth);
  source = await approvedSource(app, superAdmin.auth, world.retailer.id);
});
afterAll(disconnectTestDatabase);

describe('the collector protocol', () => {
  it('requires the collector credential', async () => {
    await request(app).post('/api/v1/scraping/runs/claim').send({ collectorId: 'c', adapters: ['dealshub_feed_v1'] }).expect(401);
    await request(app).post('/api/v1/scraping/runs/claim').set('Authorization', superAdmin.auth).send({ collectorId: 'c', adapters: ['dealshub_feed_v1'] }).expect(401);
  });

  it('hands out queued runs with what the collector needs, oldest first; nothing to do is 204', async () => {
    await request(app).post('/api/v1/scraping/runs/claim').set('Authorization', COLLECTOR_AUTH).send({ collectorId: 'c', adapters: ['dealshub_feed_v1'] }).expect(204);
    await request(app).post(`/api/v1/admin/sources/${source.id}/runs`).set('Authorization', superAdmin.auth).expect(201);
    // A collector without this adapter gets nothing.
    await request(app).post('/api/v1/scraping/runs/claim').set('Authorization', COLLECTOR_AUTH).send({ collectorId: 'c', adapters: ['other'] }).expect(204);
    const claim = await request(app).post('/api/v1/scraping/runs/claim').set('Authorization', COLLECTOR_AUTH).send({ collectorId: 'c', adapters: ['dealshub_feed_v1'] }).expect(200);
    expect(claim.body.data).toEqual({
      run: { id: expect.any(String), trigger: 'manual' },
      source: expect.objectContaining({ id: source.id, adapterKey: 'dealshub_feed_v1', endpointUrl: 'https://feeds.example.com/offers.json', requestsPerMinute: 6, obeyRobotsTxt: false }),
      retailer: { id: world.retailer.id, name: world.retailer.name, countryCode: 'CA', currencyCode: 'CAD', timezone: 'America/Toronto' },
    });
    expect(await SyncRunModel.findById(claim.body.data.run.id).lean()).toMatchObject({ status: 'running', collectorId: 'c' });
  });
});

describe('ingestion (docs/DATA_COLLECTION.md §2)', () => {
  it('matches by barcode, saves the offer for review and reports each record', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const good = offer(world);
    const unknownStore = offer(world, { externalStoreId: 'NOPE' });
    const wrongCurrency = offer(world, { currencyCode: 'USD' });
    const ended = offer(world, { startDate: torontoDate(-10), expiryDate: torontoDate(-3) });
    const malformed = { externalId: 'broken', salePrice: 3.99 };
    const res = await sendRecords(app, runId, [good, unknownStore, wrongCurrency, ended, malformed]).expect(200);
    expect(res.body.data.results.map((r: { outcome: string }) => r.outcome)).toEqual(['created', 'rejected', 'rejected', 'rejected', 'rejected']);
    expect(res.body.data.results[1].reasons[0].message).toMatch(/store id "NOPE"/);
    expect(res.body.data.results[2].reasons[0].message).toMatch(/in CAD, not USD/);
    expect(res.body.data.results[3].reasons[0].message).toMatch(/already ended/);

    const deal = await DealModel.findById(res.body.data.results[0].dealId).lean();
    expect(deal).toMatchObject({
      status: 'pending_review',
      productId: expect.anything(),
      salePriceMinor: 399,
      discountPercentage: 27.32,
      source: { type: 'collected', externalId: good.externalId, sourceUrl: 'https://feeds.example.com/offers/1' },
    });
    expect(deal!.statusHistory[0]!.note).toBe(`Collected from ${source.name}; waiting for review`);
    expect(await IngestionRejectionModel.countDocuments({ syncRunId: runId, stage: 'api' })).toBe(4);

    const done = await completeRun(app, runId, { outcome: 'succeeded', fetched: 6, rejected: [{ externalId: 'x', reasons: [{ message: 'Price missing' }] }] }).expect(200);
    expect(done.body.data).toMatchObject({ status: 'partially_succeeded', counts: { fetched: 6, submitted: 5, created: 1, rejected: 4, rejectedByCollector: 1 } });
    expect(await SourceModel.findById(source.id).lean()).toMatchObject({ lastSuccessAt: expect.any(Date), consecutiveFailures: 0 });
  });

  it('answers a resent batch with the first answer, and re-verifies an offer seen again', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const record = offer(world);
    const first = await sendRecords(app, runId, [record], 'batch-0001').expect(200);
    const replay = await sendRecords(app, runId, [record], 'batch-0001').expect(200);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data).toEqual(first.body.data);
    await sendRecords(app, runId, [record], 'bad').expect(400);
    await completeRun(app, runId).expect(200);
    expect((await SyncRunModel.findById(runId).lean())!.counts.created).toBe(1);

    // A reviewer publishes it; the next collection sees it again.
    const dealId = first.body.data.results[0].dealId;
    await request(app).post(`/api/v1/admin/deals/${dealId}/actions`).set('Authorization', superAdmin.auth).send({ action: 'approve' }).expect(200);
    const nextRun = await claimedRun(app, superAdmin.auth, source.id);
    const again = await sendRecords(app, nextRun, [{ ...record, observedAt: new Date(Date.now() + 1000).toISOString() }]).expect(200);
    expect(again.body.data.results[0]).toMatchObject({ outcome: 'reverified', dealId });
    expect(await DealModel.countDocuments({})).toBe(1);
  });

  it('replaces the earlier deal when the source changes the price of the same offer', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const first = await sendRecords(app, runId, [offer(world, { externalId: 'weekly-1' })]).expect(200);
    const second = await sendRecords(app, runId, [offer(world, { externalId: 'weekly-1', salePrice: '3.49' })]).expect(200);
    expect(second.body.data.results[0].outcome).toBe('created');
    expect(second.body.data.counts.superseded).toBe(1);
    const old = await DealModel.findById(first.body.data.results[0].dealId).lean();
    expect(old).toMatchObject({ status: 'expired', dedupeKey: null });
    expect(old!.statusHistory.at(-1)!.note).toBe(`Replaced by a newer offer from ${source.name}`);
  });

  it('publishes without review only when the source allows it, never an unusually large discount', async () => {
    await request(app).patch(`/api/v1/admin/sources/${source.id}`).set('Authorization', superAdmin.auth).send({ publishWithoutReview: true }).expect(200);
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const res = await sendRecords(app, runId, [offer(world), offer(world, { salePrice: '0.49', expiryDate: torontoDate(5) })]).expect(200);
    const [live, suspicious] = await Promise.all(res.body.data.results.map((r: { dealId: string }) => DealModel.findById(r.dealId).lean()));
    expect(live).toMatchObject({ status: 'active', lastVerifiedAt: expect.any(Date), publishedAt: expect.any(Date) });
    expect(await PriceObservationModel.countDocuments({ dealId: live!._id })).toBe(1);
    expect(suspicious).toMatchObject({ status: 'pending_review' });
    expect(suspicious!.statusHistory[0]!.note).toMatch(/unusually large discount/);

    // Collected deals go stale on their source's schedule, not the default 7 days.
    await SourceModel.updateOne({ _id: source.id }, { $set: { staleAfterHours: 1 } });
    await DealModel.updateOne({ _id: live!._id }, { $set: { lastVerifiedAt: new Date(Date.now() - 2 * 3_600_000) } });
    expect(await dealService.markStale()).toBe(1);
    expect(await DealModel.findById(live!._id).lean()).toMatchObject({ status: 'stale' });
  });

  it('places city-wide offers and offers by city code; refuses unknown places', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const res = await sendRecords(app, runId, [
      offer(world, { scope: 'city', externalStoreId: null, cityCode: 'CA-ON-TORONTO' }),
      offer(world, { scope: 'region', externalStoreId: null, regionCode: 'CA-ZZ' }),
    ]).expect(200);
    expect(res.body.data.results.map((r: { outcome: string }) => r.outcome)).toEqual(['created', 'rejected']);
    expect(await DealModel.findById(res.body.data.results[0].dealId).lean()).toMatchObject({ scope: 'city', storeId: null });
  });

  it('fails runs whose collector stopped reporting, and cancels runs nobody picked up', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    await SyncRunModel.updateOne({ _id: runId }, { $set: { heartbeatAt: new Date(Date.now() - 2 * 3_600_000) } });
    expect(await collectionService.sweep()).toEqual({ failed: 1, cancelled: 0 });
    expect(await SyncRunModel.findById(runId).lean()).toMatchObject({ status: 'failed', activeKey: null });
    expect(await SourceModel.findById(source.id).lean()).toMatchObject({ consecutiveFailures: 1, lastError: expect.stringMatching(/stopped responding/) });
    await sendRecords(app, runId, [offer(world)]).expect(409);

    await request(app).post(`/api/v1/admin/sources/${source.id}/runs`).set('Authorization', superAdmin.auth).expect(201);
    await SyncRunModel.updateOne({ status: 'queued' }, { $set: { queuedAt: new Date(Date.now() - 25 * 3_600_000) } });
    expect(await collectionService.sweep()).toEqual({ failed: 0, cancelled: 1 });
  });

  it('lets staff see runs and refused records', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    await sendRecords(app, runId, [offer(world, { externalStoreId: 'NOPE' })]).expect(200);
    await completeRun(app, runId, { outcome: 'failed', fetched: 1, errorMessage: 'Feed returned HTTP 500' }).expect(200);
    const runs = await request(app).get(`/api/v1/admin/sync-runs?sourceId=${source.id}`).set('Authorization', superAdmin.auth).expect(200);
    expect(runs.body.data[0]).toMatchObject({ id: runId, status: 'failed', errorMessage: 'Feed returned HTTP 500', source: { id: source.id }, counts: { rejected: 1 } });
    expect(runs.body.meta.counts.failed).toBe(1);
    const rejections = await request(app).get(`/api/v1/admin/ingestion-rejections?syncRunId=${runId}`).set('Authorization', superAdmin.auth).expect(200);
    expect(rejections.body.data[0]).toMatchObject({ stage: 'api', reasons: [{ path: 'externalStoreId', message: expect.stringMatching(/NOPE/) }] });
  });
});

describe('collected flyers (feed format `kind: "flyer"`)', () => {
  const flyerRecord = (overrides: Record<string, unknown> = {}) => ({
    kind: 'flyer',
    externalId: 'flyer-w48',
    title: 'Weekly flyer',
    url: 'https://www.example.com/flyer/w48',
    startDate: torontoDate(0),
    expiryDate: torontoDate(6),
    scope: 'city',
    cityCode: 'CA-ON-TORONTO',
    observedAt: new Date().toISOString(),
    ...overrides,
  });

  it('records the flyer as a draft before its offers, and links the offers to it', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const res = await sendRecords(app, runId, [flyerRecord(), offer(world, { flyerId: 'flyer-w48', flyerPage: 2 }), offer(world, { flyerId: 'unknown-flyer', salePrice: '2.49' })]).expect(200);
    expect(res.body.data.results.map((r: { kind?: string; outcome: string }) => [r.kind ?? 'offer', r.outcome])).toEqual([
      ['flyer', 'created'],
      ['offer', 'created'],
      ['offer', 'rejected'],
    ]);
    expect(res.body.data.results[2].reasons[0]).toMatchObject({ path: 'flyerId', message: expect.stringMatching(/send the flyer before its offers/) });
    const flyer = await FlyerModel.findById(res.body.data.results[0].flyerId).lean();
    expect(flyer).toMatchObject({ status: 'draft', externalId: 'flyer-w48', sourceId: expect.anything(), scope: 'city', title: 'Weekly flyer' });
    const deal = await DealModel.findById(res.body.data.results[1].dealId).lean();
    expect(deal?.source).toMatchObject({ type: 'collected', flyerPage: 2 });
    expect(deal?.source.flyerId?.toString()).toBe(flyer?._id.toString());
    expect(res.body.data.counts).toMatchObject({ submitted: 3, flyersCreated: 1, created: 1, rejected: 1 });
  });

  it('updates a flyer seen again, keeps withdrawn ones withdrawn, and refuses invalid flyers', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    await sendRecords(app, runId, [flyerRecord()]).expect(200);
    const again = await sendRecords(app, runId, [flyerRecord({ title: 'Weekly flyer (updated)' }), flyerRecord({ externalId: 'bad', expiryDate: torontoDate(90) }), flyerRecord({ externalId: 'no-url', url: 'ftp://x' })]).expect(200);
    expect(again.body.data.results.map((r: { outcome: string }) => r.outcome)).toEqual(['reverified', 'rejected', 'rejected']);
    expect(again.body.data.counts).toMatchObject({ flyersReverified: 1, rejected: 2 });
    expect(await FlyerModel.countDocuments({ externalId: 'flyer-w48' })).toBe(1);
    const flyer = await FlyerModel.findOne({ externalId: 'flyer-w48' }).lean();
    expect(flyer?.title).toBe('Weekly flyer (updated)');

    await request(app).post(`/api/v1/admin/flyers/${flyer!._id.toString()}/actions`).set('Authorization', superAdmin.auth).send({ action: 'publish' }).expect(200);
    await request(app).post(`/api/v1/admin/flyers/${flyer!._id.toString()}/actions`).set('Authorization', superAdmin.auth).send({ action: 'withdraw', note: 'Wrong region' }).expect(200);
    const third = await sendRecords(app, runId, [flyerRecord({ title: 'Changed again' })]).expect(200);
    expect(third.body.data.results[0].outcome).toBe('unchanged');
    expect((await FlyerModel.findById(flyer!._id).lean())?.status).toBe('withdrawn');
    // Offers from a withdrawn flyer are refused.
    const offers = await sendRecords(app, runId, [offer(world, { flyerId: 'flyer-w48' })]).expect(200);
    expect(offers.body.data.results[0]).toMatchObject({ outcome: 'rejected', reasons: [{ path: 'flyerId', message: expect.stringMatching(/withdrawn/) }] });
  });

  it('publishes collected flyers directly only when the source may publish without review', async () => {
    await request(app).patch(`/api/v1/admin/sources/${source.id}`).set('Authorization', superAdmin.auth).send({ publishWithoutReview: true }).expect(200);
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const res = await sendRecords(app, runId, [flyerRecord()]).expect(200);
    expect(await FlyerModel.findById(res.body.data.results[0].flyerId).lean()).toMatchObject({ status: 'published', publishedAt: expect.any(Date), lastVerifiedAt: expect.any(Date) });
  });
});
