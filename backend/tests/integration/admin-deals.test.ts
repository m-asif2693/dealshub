import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { DealModel, PriceObservationModel } from '../../src/modules/deals/deal.model';
import { dealService } from '../../src/modules/deals/deal.service';
import { type SignedIn, signInAs } from '../helpers/auth';
import { createProduct } from '../helpers/catalogue';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { createDeal, dealPayload, dealWorld, type DealWorld, TORONTO, torontoDate } from '../helpers/deals';

const app = createApp();
let admin: SignedIn;
let world: DealWorld;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  admin = await signInAs(app, 'admin');
  world = await dealWorld(app, admin.auth);
});
afterAll(disconnectTestDatabase);

const post = (body: Record<string, unknown>, auth = admin.auth) => request(app).post('/api/v1/admin/deals').set('Authorization', auth).send(body);
const act = (id: string, action: string, note?: string, auth = admin.auth) =>
  request(app).post(`/api/v1/admin/deals/${id}/actions`).set('Authorization', auth).send(note ? { action, note } : { action });
const publicDeals = () => request(app).get('/api/v1/deals').query(TORONTO).expect(200);

describe('deal access control', () => {
  it('lets reviewers read and review deals but not enter them', async () => {
    const reviewer = await signInAs(app, 'data_reviewer');
    await request(app).get('/api/v1/admin/deals').set('Authorization', reviewer.auth).expect(200);
    await post(dealPayload(world), reviewer.auth).expect(403);
    const deal = await createDeal(app, admin.auth, world);
    await act(deal.id, 'approve', undefined, reviewer.auth).expect(200);
    const shopper = await signInAs(app, 'user');
    await request(app).get('/api/v1/admin/deals').set('Authorization', shopper.auth).expect(403);
  });
});

describe('entering deals (spec 21.7)', () => {
  it('saves a deal for review with the currency, discount and place derived by the API', async () => {
    const res = await post(dealPayload(world, { title: 'Weekly special', conditions: 'Limit 4' })).expect(201);
    expect(res.body.data).toMatchObject({
      status: 'pending_review',
      availableActions: ['approve', 'reject', 'expire'],
      currencyCode: 'CAD',
      timezone: 'America/Toronto',
      scope: 'store',
      store: { id: world.store.id },
      cities: [{ id: world.torontoId, name: 'Toronto' }],
      regularPriceMinor: 549,
      salePriceMinor: 399,
      effectivePriceMinor: 399,
      discountPercentage: 27.32,
      savingsMinor: 150,
      unitPrice: { amount: '0.200', per: '100 mL' },
      startDate: torontoDate(0),
      expiryDate: torontoDate(6),
      lastVerifiedAt: null,
      publiclyVisible: false,
      hiddenReasons: ['Status: pending review'],
      statusHistory: [expect.objectContaining({ status: 'pending_review', by: { id: admin.user._id.toString(), name: admin.user.name } })],
    });
    expect(await AuditLogModel.countDocuments({ action: 'deal.created', entityType: 'deal' })).toBe(1);
    expect((await publicDeals()).body.data).toEqual([]);
  });

  it('publishes at once when a reviewer confirms the price while saving', async () => {
    const res = await post(dealPayload(world, { publish: true })).expect(201);
    expect(res.body.data).toMatchObject({ status: 'active', publiclyVisible: true, verifiedBy: { name: admin.user.name } });
    expect(res.body.data.publicPath).toBe(`/ca/ontario/toronto/products/${world.product.slug}`);
    expect(await PriceObservationModel.countDocuments({})).toBe(1);
    expect((await publicDeals()).body.data.map((deal: { id: string }) => deal.id)).toEqual([res.body.data.id]);
  });

  it('validates prices, promotion types, places, dates and provenance', async () => {
    const field = async (overrides: Record<string, unknown>) => (await post(dealPayload(world, overrides)).expect(400)).body.error.details[0];
    expect(await field({ salePrice: '5.49' })).toMatchObject({ path: 'body.salePrice', message: expect.stringMatching(/lower than the regular price/) });
    expect(await field({ salePrice: '3.999' })).toMatchObject({ path: 'body.salePrice' });
    expect(await field({ promotionType: 'member_price' })).toMatchObject({ path: 'body.conditions' });
    expect(await field({ promotionType: 'multi_buy' })).toMatchObject({ path: 'body.multiBuyQuantity' });
    expect(await field({ priceUnit: 'kg' })).toMatchObject({ path: 'body.priceUnit' });
    expect(await field({ sourceUrl: '' })).toMatchObject({ path: 'body.sourceUrl', message: expect.stringMatching(/link to the offer/) });
    expect(await field({ expiryDate: torontoDate(-1), startDate: torontoDate(-3) })).toMatchObject({ path: 'body.expiryDate', message: 'This offer has already ended' });
    expect(await field({ scope: 'store', storeId: '5f0000000000000000000000' })).toMatchObject({ path: 'body.storeId' });
    expect(await field({ scope: 'city', storeId: null })).toMatchObject({ path: 'body.cityId' });

    const usOnly = await createProduct(app, admin.auth, world.dairy, { name: 'Whole Milk', brand: 'Horizon', size: '64 fl oz', countryCodes: ['US'] });
    expect(await field({ productId: usOnly.id })).toMatchObject({ path: 'body.productId', message: expect.stringMatching(/not sold in CA/) });
  });

  it('asks for confirmation of an unusually large discount', async () => {
    const res = await post(dealPayload(world, { regularPrice: '39.99' })).expect(400);
    expect(res.body.error.details[0]).toMatchObject({ path: 'body.salePrice', code: 'confirm_large_discount' });
    await post(dealPayload(world, { regularPrice: '39.99', confirmLargeDiscount: true })).expect(201);
  });

  it('prices multi-buy, member and by-weight offers correctly', async () => {
    const multi = await post(dealPayload(world, { promotionType: 'multi_buy', multiBuyQuantity: 2, salePrice: '7.00', regularPrice: '4.29' })).expect(201);
    expect(multi.body.data).toMatchObject({ salePriceMinor: 700, multiBuyQuantity: 2, effectivePriceMinor: 350, discountPercentage: 18.41 });
    const member = await post(dealPayload(world, { promotionType: 'member_price', conditions: 'PC Optimum members', salePrice: '3.49' })).expect(201);
    expect(member.body.data).toMatchObject({ promotionType: 'member_price', conditions: 'PC Optimum members' });

    const bananas = await createProduct(app, admin.auth, world.dairy, { name: 'Bananas', brand: null, soldBy: 'weight', size: null });
    const weight = await post(dealPayload(world, { productId: bananas.id, priceUnit: 'lb', regularPrice: '0.89', salePrice: '0.69' })).expect(201);
    expect(weight.body.data).toMatchObject({ priceUnit: 'lb', unitPrice: { amount: '0.152', per: '100 g' } });
    // Without an explicit unit, a product sold by weight is priced per kg.
    const perKg = await post(dealPayload(world, { productId: bananas.id, salePrice: '1.49', regularPrice: '1.99' })).expect(201);
    expect(perKg.body.data).toMatchObject({ priceUnit: 'kg', unitPrice: { amount: '0.149', per: '100 g' } });
  });

  it('applies retailer-wide offers to every covered city', async () => {
    const city = await post(dealPayload(world, { scope: 'city', storeId: null, cityId: world.torontoId })).expect(201);
    expect(city.body.data).toMatchObject({ scope: 'city', store: null, cities: [{ name: 'Toronto' }] });
    const national = await post(dealPayload(world, { scope: 'national', storeId: null, salePrice: '3.89' })).expect(201);
    expect(national.body.data).toMatchObject({ scope: 'national', region: null, cities: [{ name: 'Toronto' }] });
  });

  it('refuses the same offer twice, but accepts it again after a rejection', async () => {
    const first = await createDeal(app, admin.auth, world);
    const duplicate = await post(dealPayload(world)).expect(409);
    expect(duplicate.body.error.context).toEqual({ dealId: first.id });
    await act(first.id, 'reject', 'Wrong store').expect(200);
    await post(dealPayload(world)).expect(201);
  });
});

describe('the review lifecycle (spec 6.4-6.5)', () => {
  it('approves, verifies, marks unverified, re-verifies and expires, keeping a history', async () => {
    const reviewer = await signInAs(app, 'data_reviewer');
    const deal = await createDeal(app, admin.auth, world);

    const approved = await act(deal.id, 'approve', undefined, reviewer.auth).expect(200);
    expect(approved.body.data).toMatchObject({ status: 'active', availableActions: ['verify', 'mark_unverified', 'expire'], verifiedBy: { name: reviewer.user.name } });
    await act(deal.id, 'approve').expect(409);

    expect((await act(deal.id, 'mark_unverified').expect(400)).body.error.details[0].path).toBe('body.note');
    await act(deal.id, 'mark_unverified', 'Flyer page no longer shows it').expect(200);
    expect((await publicDeals()).body.data).toEqual([]);

    await act(deal.id, 'verify').expect(200);
    expect((await publicDeals()).body.data).toHaveLength(1);
    expect(await PriceObservationModel.countDocuments({ dealId: deal.id })).toBe(2);

    const expired = await act(deal.id, 'expire').expect(200);
    expect(expired.body.data.status).toBe('expired');
    expect(expired.body.data.statusHistory.map((change: { status: string }) => change.status)).toEqual([
      'pending_review',
      'active',
      'unverified',
      'active',
      'expired',
    ]);
    expect((await publicDeals()).body.data).toEqual([]);
    const actions = (await AuditLogModel.find({ entityType: 'deal' }).sort({ _id: 1 }).lean()).map((entry) => entry.action);
    expect(actions.filter((action) => action !== 'deal.created')).toEqual(['deal.approved', 'deal.marked_unverified', 'deal.verified', 'deal.expired']);
  });

  it('sends an edited live deal back to review unless the editor re-verifies it', async () => {
    const deal = await createDeal(app, admin.auth, world, { publish: true });
    const edited = await request(app).patch(`/api/v1/admin/deals/${deal.id}`).set('Authorization', admin.auth).send({ salePrice: '3.79' }).expect(200);
    expect(edited.body.data).toMatchObject({ status: 'pending_review', salePriceMinor: 379, discountPercentage: 30.97 });
    const republished = await request(app)
      .patch(`/api/v1/admin/deals/${deal.id}`)
      .set('Authorization', admin.auth)
      .send({ expiryDate: torontoDate(9), publish: true })
      .expect(200);
    expect(republished.body.data).toMatchObject({ status: 'active', expiryDate: torontoDate(9) });
  });

  it('deletes only deals that were never published', async () => {
    const draft = await createDeal(app, admin.auth, world);
    await request(app).delete(`/api/v1/admin/deals/${draft.id}`).set('Authorization', admin.auth).expect(200);
    const live = await createDeal(app, admin.auth, world, { publish: true });
    const res = await request(app).delete(`/api/v1/admin/deals/${live.id}`).set('Authorization', admin.auth).expect(409);
    expect(res.body.error.message).toMatch(/kept for price history/);
  });

  it('expires ended offers and marks unverified ones stale (lifecycle jobs)', async () => {
    const ending = await createDeal(app, admin.auth, world, { publish: true });
    const old = await createDeal(app, admin.auth, world, { publish: true, salePrice: '3.89' });
    await DealModel.updateOne({ _id: ending.id }, { $set: { expiresAt: new Date(Date.now() - 60_000) } });
    await DealModel.updateOne({ _id: old.id }, { $set: { lastVerifiedAt: new Date(Date.now() - 8 * 86_400_000) } });

    await expect(dealService.expireEnded()).resolves.toBe(1);
    await expect(dealService.markStale()).resolves.toBe(1);
    expect(await DealModel.findById(ending.id).lean()).toMatchObject({ status: 'expired' });
    expect((await DealModel.findById(old.id).lean())?.statusHistory.at(-1)).toMatchObject({ status: 'stale', by: null });
    await expect(dealService.expireEnded()).resolves.toBe(0);

    const counts = (await request(app).get('/api/v1/admin/overview').set('Authorization', admin.auth).expect(200)).body.data.deals;
    expect(counts).toMatchObject({ active: 0, expired: 1, stale: 1 });
  });
});

describe('deals follow the catalogue', () => {
  it('hides deals of archived products and shows them again when restored', async () => {
    await createDeal(app, admin.auth, world, { publish: true });
    await request(app).post(`/api/v1/admin/products/${world.product.id}/archive`).set('Authorization', admin.auth).expect(200);
    expect((await publicDeals()).body.data).toEqual([]);
    await request(app).post(`/api/v1/admin/products/${world.product.id}/restore`).set('Authorization', admin.auth).expect(200);
    await request(app).patch(`/api/v1/admin/products/${world.product.id}`).set('Authorization', admin.auth).send({ enabled: true }).expect(200);
    expect((await publicDeals()).body.data).toHaveLength(1);
  });

  it('keeps products with deals (price history) and moves deals when products merge', async () => {
    const deal = await createDeal(app, admin.auth, world, { publish: true });
    const res = await request(app).delete(`/api/v1/admin/products/${world.product.id}`).set('Authorization', admin.auth).expect(409);
    expect(res.body.error.message).toMatch(/1 deal refers to this product/);

    const kept = await createProduct(app, admin.auth, world.dairy, { name: '2 % Milk', brand: 'Other Dairy', size: '2 L' });
    await request(app).post(`/api/v1/admin/products/${world.product.id}/merge`).set('Authorization', admin.auth).send({ targetId: kept.id }).expect(200);
    const moved = await DealModel.findById(deal.id).lean();
    expect(moved?.productId.toString()).toBe(kept.id);
    expect(moved?.product.brand).toBe('Other Dairy');
    expect((await PriceObservationModel.findOne({ dealId: deal.id }).lean())?.productId.toString()).toBe(kept.id);
  });
});
