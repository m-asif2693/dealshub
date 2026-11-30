import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { PriceAlertModel } from '../../src/modules/price-tracking/price-tracking.model';
import { priceTrackingService } from '../../src/modules/price-tracking/price-tracking.service';
import { type SignedIn, signInAs } from '../helpers/auth';
import { createProduct } from '../helpers/catalogue';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { createDeal, type DealWorld, dealWorld, TORONTO } from '../helpers/deals';
import { createStore } from '../helpers/retail';

const app = createApp();
let admin: SignedIn;
let shopper: SignedIn;
let other: SignedIn;
let world: DealWorld;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  admin = await signInAs(app, 'admin');
  shopper = await signInAs(app, 'user');
  other = await signInAs(app, 'user');
  world = await dealWorld(app, admin.auth);
});
afterAll(disconnectTestDatabase);

/** A live (published) deal; the admin may publish what they enter. */
function liveDeal(overrides: Record<string, unknown> = {}, target: DealWorld = world) {
  return createDeal(app, admin.auth, target, { publish: true, regularPrice: null, ...overrides });
}

describe('favourites', () => {
  it('saves products and stores, lists them with the best current offer, and removes them', async () => {
    await liveDeal({ salePrice: '3.49', regularPrice: '4.99' });
    await request(app).post('/api/v1/me/favorites').set('Authorization', shopper.auth).send({ type: 'product', id: world.product.id }).expect(201);
    await request(app).post('/api/v1/me/favorites').set('Authorization', shopper.auth).send({ type: 'product', id: world.product.id }).expect(201);
    await request(app).post('/api/v1/me/favorites').set('Authorization', shopper.auth).send({ type: 'store', id: world.store.id }).expect(201);

    const list = await request(app).get('/api/v1/me/favorites').query(TORONTO).set('Authorization', shopper.auth).expect(200);
    expect(list.headers['cache-control']).toMatch(/no-store/);
    expect(list.body.data.products).toEqual([
      expect.objectContaining({ productId: world.product.id, displayName: world.product.displayName, offerCount: 1, bestOffer: expect.objectContaining({ effectivePriceMinor: 349 }) }),
    ]);
    expect(list.body.data.stores).toEqual([expect.objectContaining({ storeId: world.store.id, available: true, path: `/ca/ontario/toronto/stores/${world.store.slug}` })]);
    expect((await request(app).get('/api/v1/me/favorites/ids').set('Authorization', shopper.auth).expect(200)).body.data).toEqual({ productIds: [world.product.id], storeIds: [world.store.id] });

    // Another user sees only their own favourites.
    expect((await request(app).get('/api/v1/me/favorites').query(TORONTO).set('Authorization', other.auth).expect(200)).body.data).toEqual({ products: [], stores: [] });
    await request(app).delete(`/api/v1/me/favorites/products/${world.product.id}`).set('Authorization', shopper.auth).expect(200);
    expect((await request(app).get('/api/v1/me/favorites/ids').set('Authorization', shopper.auth).expect(200)).body.data.productIds).toEqual([]);
    await request(app).get('/api/v1/me/favorites/ids').expect(401);
    await request(app).post('/api/v1/me/favorites').set('Authorization', shopper.auth).send({ type: 'product', id: '64b7f0c2a1b2c3d4e5f60000' }).expect(404);
  });
});

describe('price tracking', () => {
  it('alerts at once when a verified offer already meets the target, and only once per price', async () => {
    const deal = await liveDeal({ salePrice: '3.29', regularPrice: '4.99', sourceUrl: 'https://www.example.com/flyer/w48' });
    const res = await request(app)
      .post('/api/v1/me/price-trackings')
      .set('Authorization', shopper.auth)
      .send({ productId: world.product.id, location: TORONTO, targetPrice: '3.50' })
      .expect(201);
    expect(res.body.data).toMatchObject({ targetPriceMinor: 350, comparedPer: 'item', bestPriceMinor: 329, city: { name: 'Toronto' }, enabled: true });
    const alerts = await request(app).get('/api/v1/me/price-alerts').set('Authorization', shopper.auth).expect(200);
    expect(alerts.body.data).toEqual([
      expect.objectContaining({
        reason: 'target_reached',
        priceMinor: 329,
        previousPriceMinor: null,
        targetPriceMinor: 350,
        productName: world.product.displayName,
        retailerName: world.retailer.name,
        sourceUrl: 'https://www.example.com/flyer/w48',
        read: false,
      }),
    ]);
    expect(alerts.body.meta.unread).toBe(1);
    expect(deal.status).toBe('active');
    await priceTrackingService.evaluateAll();
    expect(await PriceAlertModel.countDocuments()).toBe(1);
    await request(app).post('/api/v1/me/price-alerts/read').set('Authorization', shopper.auth).expect(200);
    expect((await request(app).get('/api/v1/me/price-trackings').set('Authorization', shopper.auth).expect(200)).body.meta.unreadAlerts).toBe(0);
  });

  it('without a target, alerts when a verified price drops below the previous one; unreviewed prices never alert', async () => {
    await liveDeal({ salePrice: '3.99' });
    await request(app).post('/api/v1/me/price-trackings').set('Authorization', shopper.auth).send({ productId: world.product.id, location: TORONTO }).expect(201);
    // An offer waiting for review is not a verified price.
    await createDeal(app, admin.auth, world, { salePrice: '2.49' });
    await priceTrackingService.evaluateAll();
    expect(await PriceAlertModel.countDocuments()).toBe(0);
    const store = await createStore(app, admin.auth, world.retailer.id, world.torontoId, { name: `${world.retailer.name} Danforth` });
    await liveDeal({ salePrice: '3.19', scope: 'store', storeId: store.id });
    await priceTrackingService.evaluateAll();
    const alert = await PriceAlertModel.findOne().lean();
    expect(alert).toMatchObject({ reason: 'price_drop', priceMinor: 319, previousPriceMinor: 399, differenceMinor: 80 });
  });

  it('updates, stops and deletes trackings; other users get 404', async () => {
    const created = await request(app).post('/api/v1/me/price-trackings').set('Authorization', shopper.auth).send({ productId: world.product.id, location: TORONTO }).expect(201);
    const id = created.body.data.id;
    const lookup = await request(app).get('/api/v1/me/price-trackings/lookup').query({ ...TORONTO, productId: world.product.id }).set('Authorization', shopper.auth).expect(200);
    expect(lookup.body.data.id).toBe(id);
    await request(app).patch(`/api/v1/me/price-trackings/${id}`).set('Authorization', shopper.auth).send({ targetPrice: 'cheap' }).expect(400);
    const updated = await request(app).patch(`/api/v1/me/price-trackings/${id}`).set('Authorization', shopper.auth).send({ targetPrice: '2.99', enabled: false }).expect(200);
    expect(updated.body.data).toMatchObject({ targetPriceMinor: 299, enabled: false });
    await request(app).patch(`/api/v1/me/price-trackings/${id}`).set('Authorization', other.auth).send({ enabled: true }).expect(404);
    await request(app).delete(`/api/v1/me/price-trackings/${id}`).set('Authorization', other.auth).expect(404);
    await request(app).delete(`/api/v1/me/price-trackings/${id}`).set('Authorization', shopper.auth).expect(200);
    expect((await request(app).get('/api/v1/me/price-trackings').set('Authorization', shopper.auth).expect(200)).body.data).toEqual([]);
  });
});

describe('shopping lists and the cheapest basket', () => {
  async function newList(auth = shopper.auth) {
    return (await request(app).post('/api/v1/me/shopping-lists').set('Authorization', auth).send({ name: 'Weekly groceries', location: TORONTO }).expect(201)).body.data as { id: string };
  }

  it('keeps catalogue products and custom items, merges repeated products, and estimates honestly', async () => {
    await liveDeal({ salePrice: '3.49', regularPrice: '4.99' });
    const list = await newList();
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ productId: world.product.id, quantity: 2 }).expect(201);
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ productId: world.product.id }).expect(201);
    const withCustom = await request(app)
      .post(`/api/v1/me/shopping-lists/${list.id}/items`)
      .set('Authorization', shopper.auth)
      .send({ customName: 'Birthday candles', quantity: 1, unit: 'pack', notes: 'blue ones' })
      .expect(201);
    const dto = withCustom.body.data;
    expect(dto.items.map((item: { kind: string; name: string; quantity: number; unit: string }) => [item.kind, item.name, item.quantity, item.unit])).toEqual([
      ['product', world.product.displayName, 3, 'item'],
      ['custom', 'Birthday candles', 1, 'pack'],
    ]);
    expect(dto.items[0].cheapest).toMatchObject({ costMinor: 1047, regularCostMinor: 1497, offer: { retailer: { name: world.retailer.name } } });
    expect(dto.summary).toMatchObject({ totalItems: 2, remaining: 2, pricedRemaining: 1, estimatedTotalMinor: 1047, savingsMinor: 450, complete: false });
    expect(dto.summary.unpricedItemIds).toEqual([dto.items[1].id]);

    // Validation: whole packages, no units the product isn't sold in, a product or a name.
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ productId: world.product.id, quantity: 1.5 }).expect(400);
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ productId: world.product.id, unit: 'kg' }).expect(400);
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ quantity: 1 }).expect(400);

    const bought = await request(app).patch(`/api/v1/me/shopping-lists/${list.id}/items/${dto.items[0].id}`).set('Authorization', shopper.auth).send({ purchased: true }).expect(200);
    expect(bought.body.data.summary).toMatchObject({ purchased: 1, remaining: 1, estimatedTotalMinor: 0, complete: false });
    await request(app).delete(`/api/v1/me/shopping-lists/${list.id}/items/${dto.items[1].id}`).set('Authorization', shopper.auth).expect(200);
    const renamed = await request(app).patch(`/api/v1/me/shopping-lists/${list.id}`).set('Authorization', shopper.auth).send({ name: 'Party' }).expect(200);
    expect(renamed.body.data).toMatchObject({ name: 'Party', itemCount: 1, purchasedCount: 1 });
    expect((await request(app).get('/api/v1/me/shopping-lists').set('Authorization', shopper.auth).expect(200)).body.data).toEqual([expect.objectContaining({ id: list.id, name: 'Party' })]);
  });

  it('keeps lists private', async () => {
    const list = await newList();
    await request(app).get(`/api/v1/me/shopping-lists/${list.id}`).set('Authorization', other.auth).expect(404);
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', other.auth).send({ customName: 'x' }).expect(404);
    await request(app).delete(`/api/v1/me/shopping-lists/${list.id}`).set('Authorization', other.auth).expect(404);
    await request(app).get(`/api/v1/me/shopping-lists/${list.id}/basket`).set('Authorization', other.auth).expect(404);
    await request(app).delete(`/api/v1/me/shopping-lists/${list.id}`).set('Authorization', shopper.auth).expect(200);
  });

  it('finds the cheapest store and the cheapest split, with what is missing', async () => {
    const dairy = world.dairy;
    const butter = await createProduct(app, admin.auth, dairy, { name: 'Butter', brand: 'Farm Co', size: '454 g' });
    const second = await dealWorld(app, admin.auth);
    // Retailer 1 (world): milk 3.49, butter 5.99. Retailer 2: butter 4.49 only.
    await liveDeal({ salePrice: '3.49' });
    await liveDeal({ productId: butter.id, salePrice: '5.99' });
    await liveDeal({ productId: butter.id, salePrice: '4.49' }, second);

    const list = await newList();
    for (const productId of [world.product.id, butter.id]) {
      await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ productId }).expect(201);
    }
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ customName: 'Candles' }).expect(201);

    const basket = await request(app).get(`/api/v1/me/shopping-lists/${list.id}/basket`).query({ maxStores: 2 }).set('Authorization', shopper.auth).expect(200);
    const data = basket.body.data;
    expect(data.storeBaskets.map((entry: { retailer: { name: string }; totalMinor: number; complete: boolean }) => [entry.retailer.name, entry.totalMinor, entry.complete])).toEqual([
      [world.retailer.name, 948, false],
      [second.retailer.name, 449, false],
    ]);
    expect(data.plan).toMatchObject({ totalMinor: 798, coveragePercent: 66, complete: false });
    expect(data.plan.storeBasketIndices).toHaveLength(2);
    expect(data.tradeOffs.map((entry: { stores: number; totalMinor: number }) => [entry.stores, entry.totalMinor])).toEqual([
      [1, 948],
      [2, 798],
    ]);

    const single = await request(app).get(`/api/v1/me/shopping-lists/${list.id}/basket`).query({ maxStores: 1 }).set('Authorization', shopper.auth).expect(200);
    expect(single.body.data.plan.totalMinor).toBe(948);
    const strict = await request(app).get(`/api/v1/me/shopping-lists/${list.id}/basket`).query({ minCoverage: 100 }).set('Authorization', shopper.auth).expect(200);
    expect(strict.body.data).toMatchObject({ plan: null, belowMinimumCoverage: true });
    const preferred = await request(app)
      .get(`/api/v1/me/shopping-lists/${list.id}/basket`)
      .query({ preferredStores: second.store.id })
      .set('Authorization', shopper.auth)
      .expect(200);
    expect(preferred.body.data.plan.totalMinor).toBe(449);
  });
});

describe('product comparison', () => {
  it('compares unit prices only between products measured the same way', async () => {
    const oneLitre = await createProduct(app, admin.auth, world.dairy, { name: '2% Milk', brand: 'Other Dairy', size: '1 L' });
    const cheese = await createProduct(app, admin.auth, world.dairy, { name: 'Cheddar', brand: 'Other Dairy', size: '400 g' });
    await liveDeal({ salePrice: '3.99' });
    await liveDeal({ productId: oneLitre.id, salePrice: '2.49' });
    await liveDeal({ productId: cheese.id, salePrice: '5.99' });

    const res = await request(app).get('/api/v1/compare').query({ ...TORONTO, products: `${world.product.slug},${oneLitre.slug},${cheese.slug},no-such-product` }).expect(200);
    const rows = res.body.data.products as { product: { slug: string }; role: string; unitGroup: string; cheapestPerUnit: boolean; bestOffer: { unitPrice: { amount: string } } }[];
    expect(rows.map((row) => [row.product.slug, row.role, row.unitGroup, row.cheapestPerUnit, row.bestOffer.unitPrice.amount])).toEqual([
      [world.product.slug, 'reference', '100 mL', true, '0.200'],
      [oneLitre.slug, 'alternative', '100 mL', false, '0.249'],
      [cheese.slug, 'alternative', '100 g', false, '1.498'],
    ]);
    expect(res.body.data.missingSlugs).toEqual(['no-such-product']);
    await request(app).get('/api/v1/compare').query({ ...TORONTO, products: 'a,b,c,d,e' }).expect(400);
  });
});

describe('catalogue merges', () => {
  it('moves saved products, tracking and list items to the product kept', async () => {
    const duplicate = await createProduct(app, admin.auth, world.dairy, { name: '2 % Milk', brand: `${world.product.displayName.split(' ')[0]} Dup`, size: '2 L' });
    await request(app).post('/api/v1/me/favorites').set('Authorization', shopper.auth).send({ type: 'product', id: duplicate.id }).expect(201);
    const list = (await request(app).post('/api/v1/me/shopping-lists').set('Authorization', shopper.auth).send({ name: 'L', location: TORONTO }).expect(201)).body.data;
    await request(app).post(`/api/v1/me/shopping-lists/${list.id}/items`).set('Authorization', shopper.auth).send({ productId: duplicate.id }).expect(201);
    await request(app).post(`/api/v1/admin/products/${duplicate.id}/merge`).set('Authorization', admin.auth).send({ targetId: world.product.id }).expect(200);
    expect((await request(app).get('/api/v1/me/favorites/ids').set('Authorization', shopper.auth).expect(200)).body.data.productIds).toEqual([world.product.id]);
    const after = await request(app).get(`/api/v1/me/shopping-lists/${list.id}`).set('Authorization', shopper.auth).expect(200);
    expect(after.body.data.items[0].productId).toBe(world.product.id);
  });
});
