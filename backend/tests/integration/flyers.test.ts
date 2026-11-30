import { existsSync } from 'node:fs';
import { trusted } from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { DealModel } from '../../src/modules/deals/deal.model';
import { FlyerModel } from '../../src/modules/flyers/flyer.model';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { getStorage, LocalStorageDriver, thumbnailKey } from '../../src/modules/media/storage';
import { type SignedIn, signInAs } from '../helpers/auth';
import { testPng } from '../helpers/catalogue';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { createDeal, type DealWorld, dealWorld, TORONTO, torontoDate } from '../helpers/deals';
import { createFlyer, flyerPayload, flyerSource, publishFlyer } from '../helpers/flyers';
import { createStore } from '../helpers/retail';

const app = createApp();
let superAdmin: SignedIn;
let admin: SignedIn;
let reviewer: SignedIn;
let world: DealWorld;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  superAdmin = await signInAs(app, 'super_admin');
  admin = await signInAs(app, 'admin');
  reviewer = await signInAs(app, 'data_reviewer');
  world = await dealWorld(app, admin.auth);
});
afterAll(disconnectTestDatabase);

const publicList = (query: Record<string, string> = {}) => request(app).get('/api/v1/flyers').query({ ...TORONTO, ...query });
const publicFlyer = (slug: string) => request(app).get(`/api/v1/flyers/${slug}`).query(TORONTO);

/** Moves a flyer's printed dates (tests cannot wait for a week to pass). */
async function setDates(flyerId: string, startDays: number, endDays: number): Promise<void> {
  const startDate = torontoDate(startDays);
  const expiryDate = torontoDate(endDays);
  await FlyerModel.updateOne(
    { _id: flyerId },
    {
      startDate,
      expiryDate,
      startsAt: new Date(`${startDate}T05:00:00Z`),
      expiresAt: new Date(new Date(`${expiryDate}T05:00:00Z`).getTime() + 86_400_000),
    },
  );
}

describe('recording flyers', () => {
  it('records a draft with its area, printed dates, link to the original and a readable address', async () => {
    const res = await request(app).post('/api/v1/admin/flyers').set('Authorization', admin.auth).send(flyerPayload(world, { title: 'Weekly Flyer' })).expect(201);
    expect(res.body.data).toMatchObject({
      status: 'draft',
      timing: 'current',
      title: 'Weekly Flyer',
      slug: `${world.retailer.slug}-weekly-flyer-${torontoDate(-1)}`,
      scope: 'city',
      cities: [{ id: world.torontoId, name: 'Toronto' }],
      timezone: 'America/Toronto',
      currencyCode: 'CAD',
      flyerUrl: 'https://www.example.com/flyer/this-week',
      source: null,
      viewerAllowed: false,
      pages: [],
      availableActions: ['publish'],
      publiclyVisible: false,
      hiddenReasons: ['Not published yet'],
      publicPath: `/ca/ontario/toronto/flyers/${world.retailer.slug}-weekly-flyer-${torontoDate(-1)}`,
    });
    expect(res.body.data.viewerProblems[0]).toMatch(/no source/);
    // A second flyer with the same title and dates gets its own address.
    const twin = await createFlyer(app, admin.auth, world, { title: 'Weekly Flyer' });
    expect(twin.slug).toBe(`${world.retailer.slug}-weekly-flyer-${torontoDate(-1)}-2`);
    expect(await AuditLogModel.countDocuments({ entityType: 'flyer', action: 'flyer.created' })).toBe(2);
  });

  it('validates the dates, the link, the area and the source', async () => {
    const post = (overrides: Record<string, unknown>) => request(app).post('/api/v1/admin/flyers').set('Authorization', admin.auth).send(flyerPayload(world, overrides));
    expect((await post({ startDate: torontoDate(3), expiryDate: torontoDate(1) }).expect(400)).body.error.details[0].path).toBe('body.expiryDate');
    expect((await post({ startDate: torontoDate(-10), expiryDate: torontoDate(-2) }).expect(400)).body.error.message).toMatch(/already ended/);
    expect((await post({ startDate: torontoDate(0), expiryDate: torontoDate(60) }).expect(400)).body.error.message).toMatch(/at most 45 days/);
    expect((await post({ expiryDate: undefined }).expect(400)).body.error.details[0].path).toBe('body.expiryDate');
    expect((await post({ flyerUrl: 'javascript:alert(1)' }).expect(400)).body.error.details[0].path).toBe('body.flyerUrl');
    expect((await post({ scope: 'store', storeId: null }).expect(400)).body.error.details[0].path).toBe('body.storeId');
    const other = await dealWorld(app, admin.auth);
    expect((await post({ scope: 'store', storeId: other.store.id }).expect(400)).body.error.details[0].path).toBe('body.storeId');
    const otherSource = await flyerSource(app, superAdmin.auth, other.retailer.id);
    expect((await post({ sourceId: otherSource.id }).expect(400)).body.error.details[0].path).toBe('body.sourceId');
    await post({ unknownField: 1 }).expect(400);
  });

  it('lets admins write flyers; data reviewers only read them', async () => {
    await request(app).post('/api/v1/admin/flyers').set('Authorization', reviewer.auth).send(flyerPayload(world)).expect(403);
    const flyer = await createFlyer(app, admin.auth, world);
    await request(app).get(`/api/v1/admin/flyers/${flyer.id}`).set('Authorization', reviewer.auth).expect(200);
    await request(app).get('/api/v1/admin/flyers').set('Authorization', reviewer.auth).expect(200);
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/actions`).set('Authorization', reviewer.auth).send({ action: 'publish' }).expect(403);
    await request(app).get('/api/v1/admin/flyers').expect(401);
  });

  it('edits details while keeping the address, and refuses retailer changes', async () => {
    const flyer = await createFlyer(app, admin.auth, world);
    const res = await request(app)
      .patch(`/api/v1/admin/flyers/${flyer.id}`)
      .set('Authorization', admin.auth)
      .send({ title: 'Holiday flyer', scope: 'store', storeId: world.store.id, documentUrl: 'https://www.example.com/flyer.pdf' })
      .expect(200);
    expect(res.body.data).toMatchObject({ title: 'Holiday flyer', slug: flyer.slug, scope: 'store', store: { id: world.store.id }, documentUrl: 'https://www.example.com/flyer.pdf' });
    await request(app).patch(`/api/v1/admin/flyers/${flyer.id}`).set('Authorization', admin.auth).send({ retailerId: world.retailer.id }).expect(400);
    expect(await AuditLogModel.countDocuments({ entityType: 'flyer', action: 'flyer.updated' })).toBe(1);
  });

  it('publishes, verifies and withdraws (with a reason), and republishes', async () => {
    const flyer = await createFlyer(app, admin.auth, world);
    const published = await publishFlyer(app, admin.auth, flyer.id);
    expect(published).toMatchObject({ status: 'published', publiclyVisible: true, availableActions: ['withdraw', 'verify'], lastVerifiedAt: expect.any(String) });
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/actions`).set('Authorization', admin.auth).send({ action: 'publish' }).expect(409);
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/actions`).set('Authorization', admin.auth).send({ action: 'verify' }).expect(200);
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/actions`).set('Authorization', admin.auth).send({ action: 'withdraw' }).expect(400);
    const withdrawn = await request(app)
      .post(`/api/v1/admin/flyers/${flyer.id}/actions`)
      .set('Authorization', admin.auth)
      .send({ action: 'withdraw', note: 'The retailer replaced it' })
      .expect(200);
    expect(withdrawn.body.data).toMatchObject({ status: 'withdrawn', hiddenReasons: ['Withdrawn'] });
    expect(withdrawn.body.data.statusHistory.at(-1)).toMatchObject({ status: 'withdrawn', note: 'The retailer replaced it', by: { name: admin.user.name } });
    await publishFlyer(app, admin.auth, flyer.id);
    expect(await AuditLogModel.countDocuments({ entityType: 'flyer', action: 'flyer.published' })).toBe(2);
  });

  it('does not publish a flyer that has ended', async () => {
    const flyer = await createFlyer(app, admin.auth, world);
    await setDates(flyer.id, -9, -3);
    const res = await request(app).post(`/api/v1/admin/flyers/${flyer.id}/actions`).set('Authorization', admin.auth).send({ action: 'publish' }).expect(409);
    expect(res.body.error.message).toMatch(/already ended/);
    // Its notes can still be edited (its dates stay as printed).
    await request(app).patch(`/api/v1/admin/flyers/${flyer.id}`).set('Authorization', admin.auth).send({ notes: 'Kept for reference' }).expect(200);
  });

  it('deletes only flyers that were never published and have no offers', async () => {
    const draft = await createFlyer(app, admin.auth, world);
    await request(app).delete(`/api/v1/admin/flyers/${draft.id}`).set('Authorization', admin.auth).expect(200);
    expect(await FlyerModel.countDocuments({ _id: draft.id })).toBe(0);

    const published = await createFlyer(app, admin.auth, world);
    await publishFlyer(app, admin.auth, published.id);
    expect((await request(app).delete(`/api/v1/admin/flyers/${published.id}`).set('Authorization', admin.auth).expect(409)).body.error.message).toMatch(/Withdraw it instead/);

    const withOffer = await createFlyer(app, admin.auth, world);
    await createDeal(app, admin.auth, world, { flyerId: withOffer.id });
    expect((await request(app).delete(`/api/v1/admin/flyers/${withOffer.id}`).set('Authorization', admin.auth).expect(409)).body.error.message).toMatch(/1 deal was taken/);
  });

  it('lists flyers for staff with filters and counts', async () => {
    const current = await createFlyer(app, admin.auth, world, { title: 'Current flyer' });
    await publishFlyer(app, admin.auth, current.id);
    await createFlyer(app, admin.auth, world, { title: 'Next week', startDate: torontoDate(6), expiryDate: torontoDate(12) });
    const all = await request(app).get('/api/v1/admin/flyers').set('Authorization', admin.auth).expect(200);
    expect(all.body.data).toHaveLength(2);
    expect(all.body.meta.counts).toEqual({ draft: 1, published: 1, withdrawn: 0 });
    const upcoming = await request(app).get('/api/v1/admin/flyers').query({ timing: 'upcoming' }).set('Authorization', admin.auth).expect(200);
    expect(upcoming.body.data.map((flyer: { title: string }) => flyer.title)).toEqual(['Next week']);
    const searched = await request(app).get('/api/v1/admin/flyers').query({ q: 'current', status: 'published' }).set('Authorization', admin.auth).expect(200);
    expect(searched.body.data.map((flyer: { title: string }) => flyer.title)).toEqual(['Current flyer']);
    const overview = await request(app).get('/api/v1/admin/overview').set('Authorization', admin.auth).expect(200);
    expect(overview.body.data.flyers).toEqual({ draft: 1, published: 1, withdrawn: 0, current: 1 });
  });
});

describe('flyer pages (only where the source permits it)', () => {
  it('refuses pages without a source that allows redistribution', async () => {
    const noSource = await createFlyer(app, admin.auth, world);
    const res = await request(app).post(`/api/v1/admin/flyers/${noSource.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(), 'page1.png').expect(409);
    expect(res.body.error.message).toMatch(/can't be stored/);

    const notRedistributable = await flyerSource(app, superAdmin.auth, world.retailer.id, { redistributionAllowed: false });
    const flyer = await createFlyer(app, admin.auth, world, { sourceId: notRedistributable.id });
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(), 'page1.png').expect(409);
    const denied = await flyerSource(app, superAdmin.auth, world.retailer.id, { status: 'denied' });
    const deniedFlyer = await createFlyer(app, admin.auth, world, { sourceId: denied.id });
    await request(app).post(`/api/v1/admin/flyers/${deniedFlyer.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(), 'page1.png').expect(409);
  });

  it('stores re-encoded pages, reorders and removes them, and keeps pages tied to a permitting source', async () => {
    const source = await flyerSource(app, superAdmin.auth, world.retailer.id);
    const flyer = await createFlyer(app, admin.auth, world, { sourceId: source.id });
    const first = await request(app).post(`/api/v1/admin/flyers/${flyer.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(2400, 3200), 'page1.png').expect(201);
    expect(first.body.data.viewerAllowed).toBe(true);
    expect(first.body.data.pages[0]).toMatchObject({ number: 1, width: 1350, height: 1800, url: expect.stringMatching(/^\/api\/v1\/media\/flyer-pages\/.+\.webp$/) });
    const second = await request(app).post(`/api/v1/admin/flyers/${flyer.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(), 'page2.png').expect(201);
    const [page1, page2] = second.body.data.pages as { id: string; url: string }[];

    // Files are served by the media route.
    await request(app).get(page1!.url).expect(200).expect('Content-Type', /image\/webp/);
    // Not an image: refused.
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/pages`).set('Authorization', admin.auth).attach('image', Buffer.from('%PDF-1.7'), 'flyer.pdf').expect(415);

    const reordered = await request(app).put(`/api/v1/admin/flyers/${flyer.id}/pages/order`).set('Authorization', admin.auth).send({ pageIds: [page2!.id, page1!.id] }).expect(200);
    expect(reordered.body.data.pages.map((page: { id: string; number: number }) => [page.id, page.number])).toEqual([
      [page2!.id, 1],
      [page1!.id, 2],
    ]);
    await request(app).put(`/api/v1/admin/flyers/${flyer.id}/pages/order`).set('Authorization', admin.auth).send({ pageIds: [page1!.id] }).expect(409);

    // A source that does not permit showing pages cannot replace this one while pages exist.
    const res = await request(app).patch(`/api/v1/admin/flyers/${flyer.id}`).set('Authorization', admin.auth).send({ sourceId: null }).expect(400);
    expect(res.body.error.details[0]).toMatchObject({ path: 'body.sourceId', message: expect.stringMatching(/Remove the pages first/) });

    const stored = await FlyerModel.findById(flyer.id).lean();
    const storage = getStorage();
    if (!(storage instanceof LocalStorageDriver) || !stored) throw new Error('expected local storage');
    const key = stored.pages.find((page) => page._id.toString() === page1!.id)!.key;
    await request(app).delete(`/api/v1/admin/flyers/${flyer.id}/pages/${page1!.id}`).set('Authorization', admin.auth).expect(200);
    expect(existsSync(storage.absolutePath(key))).toBe(false);
    expect(existsSync(storage.absolutePath(thumbnailKey(key)))).toBe(false);
    expect(await AuditLogModel.countDocuments({ entityType: 'flyer', action: trusted({ $in: ['flyer.page_added', 'flyer.page_removed', 'flyer.pages_reordered'] }) })).toBe(4);
  });
});

describe('offers taken from a flyer', () => {
  it('links the deal to its flyer and page, with the flyer link as the default source', async () => {
    const source = await flyerSource(app, superAdmin.auth, world.retailer.id);
    const flyer = await createFlyer(app, admin.auth, world, { sourceId: source.id });
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(), 'page1.png').expect(201);
    const res = await request(app)
      .post('/api/v1/admin/deals')
      .set('Authorization', admin.auth)
      .send({ productId: world.product.id, retailerId: world.retailer.id, scope: 'city', cityId: world.torontoId, salePrice: '3.49', regularPrice: '4.99', startDate: torontoDate(-1), expiryDate: torontoDate(5), flyerId: flyer.id, flyerPage: 1 })
      .expect(201);
    expect(res.body.data.source).toMatchObject({
      type: 'manual',
      sourceUrl: 'https://www.example.com/flyer/this-week',
      flyer: { id: flyer.id, title: flyer.title, page: 1, startDate: torontoDate(-1), expiryDate: torontoDate(5) },
    });
    const listed = await request(app).get('/api/v1/admin/deals').query({ flyerId: flyer.id, status: 'all' }).set('Authorization', admin.auth).expect(200);
    expect(listed.body.data).toHaveLength(1);
    const admin1 = await request(app).get(`/api/v1/admin/flyers/${flyer.id}`).set('Authorization', admin.auth).expect(200);
    expect(admin1.body.data.dealCounts).toEqual({ pending_review: 1 });
  });

  it('checks the flyer: same retailer, not withdrawn, page within the flyer', async () => {
    const source = await flyerSource(app, superAdmin.auth, world.retailer.id);
    const flyer = await createFlyer(app, admin.auth, world, { sourceId: source.id });
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(), 'page1.png').expect(201);
    const other = await dealWorld(app, admin.auth);
    const otherFlyer = await createFlyer(app, admin.auth, other);
    const post = (overrides: Record<string, unknown>) =>
      request(app)
        .post('/api/v1/admin/deals')
        .set('Authorization', admin.auth)
        .send({ productId: world.product.id, retailerId: world.retailer.id, scope: 'store', storeId: world.store.id, salePrice: '3.49', sourceNote: 'Flyer', ...overrides });
    expect((await post({ flyerId: otherFlyer.id }).expect(400)).body.error.details[0].path).toBe('body.flyerId');
    expect((await post({ flyerId: flyer.id, flyerPage: 3 }).expect(400)).body.error.details[0].message).toBe('This flyer has 1 page');
    await publishFlyer(app, admin.auth, flyer.id);
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/actions`).set('Authorization', admin.auth).send({ action: 'withdraw', note: 'Wrong week' }).expect(200);
    expect((await post({ flyerId: flyer.id }).expect(400)).body.error.details[0].message).toMatch(/withdrawn/);
  });

  it('keeps the flyer reference when the deal is edited', async () => {
    const flyer = await createFlyer(app, admin.auth, world);
    const deal = await createDeal(app, admin.auth, world, { flyerId: flyer.id, flyerPage: 4 });
    const edited = await request(app).patch(`/api/v1/admin/deals/${deal.id}`).set('Authorization', admin.auth).send({ salePrice: '3.79' }).expect(200);
    expect(edited.body.data.source.flyer).toMatchObject({ id: flyer.id, page: 4 });
    expect((await DealModel.findById(deal.id).lean())?.source.flyerPage).toBe(4);
  });
});

describe('public flyers', () => {
  it('lists published current and upcoming flyers in the city; drafts and withdrawn flyers stay hidden', async () => {
    const current = await createFlyer(app, admin.auth, world, { title: 'This week' });
    await publishFlyer(app, admin.auth, current.id);
    const upcoming = await createFlyer(app, admin.auth, world, { title: 'Next week', startDate: torontoDate(6), expiryDate: torontoDate(12) });
    await publishFlyer(app, admin.auth, upcoming.id);
    await createFlyer(app, admin.auth, world, { title: 'Draft' });
    const withdrawn = await createFlyer(app, admin.auth, world, { title: 'Withdrawn' });
    await publishFlyer(app, admin.auth, withdrawn.id);
    await request(app).post(`/api/v1/admin/flyers/${withdrawn.id}/actions`).set('Authorization', admin.auth).send({ action: 'withdraw', note: 'Error' }).expect(200);

    const res = await publicList().expect(200);
    expect(res.headers['cache-control']).toMatch(/public/);
    expect(res.body.data.map((flyer: { title: string; timing: string }) => [flyer.title, flyer.timing]).sort()).toEqual([
      ['Next week', 'upcoming'],
      ['This week', 'current'],
    ]);
    expect(res.body.data.find((flyer: { title: string }) => flyer.title === 'This week')).toMatchObject({
      placeLabel: `All ${world.retailer.name} stores in Toronto`,
      retailer: { slug: world.retailer.slug, name: world.retailer.name },
      flyerUrl: 'https://www.example.com/flyer/this-week',
      path: `/ca/ontario/toronto/flyers/${current.slug}`,
      viewer: { allowed: false, pageCount: 0 },
      cover: null,
      documentUrl: null,
    });
    expect((await publicList({ timing: 'upcoming' }).expect(200)).body.data.map((flyer: { title: string }) => flyer.title)).toEqual(['Next week']);
    await publicFlyer(current.slug).expect(200);
    await request(app).get('/api/v1/flyers/no-such-flyer').query(TORONTO).expect(404);
  });

  it('shows pages and the document only while the source permits it', async () => {
    const source = await flyerSource(app, superAdmin.auth, world.retailer.id);
    const flyer = await createFlyer(app, admin.auth, world, { sourceId: source.id, documentUrl: 'https://www.example.com/flyer.pdf' });
    await request(app).post(`/api/v1/admin/flyers/${flyer.id}/pages`).set('Authorization', admin.auth).attach('image', await testPng(), 'page1.png').expect(201);
    await publishFlyer(app, admin.auth, flyer.id);

    const shown = await publicFlyer(flyer.slug).expect(200);
    expect(shown.body.data).toMatchObject({ viewer: { allowed: true, pageCount: 1 }, documentUrl: 'https://www.example.com/flyer.pdf', cover: { number: 1 } });
    expect(shown.body.data.pages).toHaveLength(1);

    await request(app).post(`/api/v1/admin/sources/${source.id}/permission`).set('Authorization', superAdmin.auth).send({ status: 'revoked', notes: 'Agreement ended' }).expect(200);
    const hidden = await publicFlyer(flyer.slug).expect(200);
    expect(hidden.body.data).toMatchObject({ viewer: { allowed: false, pageCount: 0 }, documentUrl: null, cover: null, pages: [], flyerUrl: 'https://www.example.com/flyer/this-week' });
    const staff = await request(app).get(`/api/v1/admin/flyers/${flyer.id}`).set('Authorization', admin.auth).expect(200);
    expect(staff.body.data.viewerProblems).toEqual([expect.stringMatching(/is revoked, not approved/), expect.stringMatching(/does not allow republishing/)]);
  });

  it('keeps expired flyers listed only where the source permits historical access', async () => {
    const archived = await flyerSource(app, superAdmin.auth, world.retailer.id, { historicalAccessAllowed: true });
    const plain = await flyerSource(app, superAdmin.auth, world.retailer.id);
    const kept = await createFlyer(app, admin.auth, world, { title: 'Last week kept', sourceId: archived.id });
    const gone = await createFlyer(app, admin.auth, world, { title: 'Last week gone', sourceId: plain.id });
    const noSource = await createFlyer(app, admin.auth, world, { title: 'Last week no source' });
    for (const flyer of [kept, gone, noSource]) {
      await publishFlyer(app, admin.auth, flyer.id);
      await setDates(flyer.id, -10, -4);
    }
    expect((await publicList().expect(200)).body.data).toEqual([]);
    expect((await publicList({ timing: 'expired' }).expect(200)).body.data.map((flyer: { title: string; timing: string }) => [flyer.title, flyer.timing])).toEqual([['Last week kept', 'expired']]);
    await publicFlyer(kept.slug).expect(200);
    await publicFlyer(gone.slug).expect(404);
    await publicFlyer(noSource.slug).expect(404);
    const staff = await request(app).get(`/api/v1/admin/flyers/${gone.id}`).set('Authorization', admin.auth).expect(200);
    expect(staff.body.data.hiddenReasons).toEqual(['The flyer has ended (its source does not permit showing past flyers)']);
  });

  it('filters by retailer, store and week, and offers those choices', async () => {
    const cityWide = await createFlyer(app, admin.auth, world, { title: 'City flyer' });
    await publishFlyer(app, admin.auth, cityWide.id);
    const otherStore = await createStore(app, admin.auth, world.retailer.id, world.torontoId, { name: `${world.retailer.name} Danforth` });
    const storeOnly = await createFlyer(app, admin.auth, world, { title: 'Danforth only', scope: 'store', storeId: otherStore.id, cityId: null });
    await publishFlyer(app, admin.auth, storeOnly.id);
    const other = await dealWorld(app, admin.auth);
    const nextWeek = await createFlyer(app, admin.auth, other, { title: 'Other next week', startDate: torontoDate(7), expiryDate: torontoDate(9) });
    await publishFlyer(app, admin.auth, nextWeek.id);

    const titles = async (query: Record<string, string>) => ((await publicList(query).expect(200)).body.data as { title: string }[]).map((flyer) => flyer.title).sort();
    expect(await titles({ retailer: other.retailer.slug })).toEqual(['Other next week']);
    // A store shows its own flyers and its retailer's flyers for the city.
    expect(await titles({ store: world.store.slug })).toEqual(['City flyer']);
    expect(await titles({ store: otherStore.slug })).toEqual(['City flyer', 'Danforth only']);
    const facets = await request(app).get('/api/v1/flyers/facets').query(TORONTO).expect(200);
    expect(facets.body.data.retailers).toEqual(
      expect.arrayContaining([
        { slug: world.retailer.slug, name: world.retailer.name, count: 2 },
        { slug: other.retailer.slug, name: other.retailer.name, count: 1 },
      ]),
    );
    const weeks = facets.body.data.weeks as { week: string; first: string; last: string }[];
    expect(weeks.length).toBeGreaterThanOrEqual(2);
    const lastWeek = weeks.at(-1)!;
    expect(await titles({ week: lastWeek.week })).toContain('Other next week');
    await publicList({ week: '2026-W60' }).expect(400);
    await publicList({ retailer: 'no-such-retailer' }).expect(404);
  });

  it('hides flyers of hidden retailers and stores', async () => {
    const flyer = await createFlyer(app, admin.auth, world, { scope: 'store', storeId: world.store.id });
    await publishFlyer(app, admin.auth, flyer.id);
    expect((await publicList().expect(200)).body.data).toHaveLength(1);
    await request(app).patch(`/api/v1/admin/stores/${world.store.id}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    expect((await publicList().expect(200)).body.data).toHaveLength(0);
    await publicFlyer(flyer.slug).expect(404);
  });

  it('lists the live deals taken from a flyer', async () => {
    const flyer = await createFlyer(app, admin.auth, world);
    await publishFlyer(app, admin.auth, flyer.id);
    const deal = await createDeal(app, admin.auth, world, { flyerId: flyer.id });
    await createDeal(app, admin.auth, world, { salePrice: '2.99' });
    expect((await request(app).get('/api/v1/deals').query({ ...TORONTO, flyer: flyer.slug }).expect(200)).body.data).toEqual([]);
    await request(app).post(`/api/v1/admin/deals/${deal.id}/actions`).set('Authorization', reviewer.auth).send({ action: 'approve' }).expect(200);
    const listed = await request(app).get('/api/v1/deals').query({ ...TORONTO, flyer: flyer.slug }).expect(200);
    expect(listed.body.data.map((item: { id: string }) => item.id)).toEqual([deal.id]);
    await request(app).get('/api/v1/deals').query({ ...TORONTO, flyer: 'no-such-flyer' }).expect(404);
  });
});
