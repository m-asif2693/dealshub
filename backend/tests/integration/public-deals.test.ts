import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { PriceObservationModel } from '../../src/modules/deals/deal.model';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { type SignedIn, signInAs } from '../helpers/auth';
import { categoryIdBySlug, createCategory, createProduct } from '../helpers/catalogue';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { createDeal, dealWorld, type DealWorld, TORONTO, torontoDate } from '../helpers/deals';
import { enableUnitedStatesWithNewYorkCity } from '../helpers/fixtures';
import { createRetailer, createStore } from '../helpers/retail';

const app = createApp();
let admin: SignedIn;
let world: DealWorld;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  admin = await signInAs(app, 'admin');
  world = await dealWorld(app, admin.auth);
});
afterAll(disconnectTestDatabase);

function get(path: string, query: Record<string, string | number> = {}) {
  return request(app).get(`/api/v1${path}`).query({ ...TORONTO, ...query });
}
const ids = (res: request.Response) => res.body.data.map((item: { id: string }) => item.id);

/** Three live offers: milk at the store, yogurt retailer-wide in Toronto, bread at another retailer (no discount). */
async function threeOffers() {
  const bakery = await categoryIdBySlug('bakery');
  const yogurt = await createProduct(app, admin.auth, world.dairy, { name: 'Greek Yogurt', brand: 'Oikos', size: '650 g' });
  const bread = await createProduct(app, admin.auth, bakery, { name: 'White Bread', brand: "Dempster's", size: '675 g' });
  const milk = await createDeal(app, admin.auth, world, { publish: true, expiryDate: torontoDate(2) });
  const yogurtDeal = await createDeal(app, admin.auth, world, {
    publish: true,
    productId: yogurt.id,
    scope: 'city',
    storeId: null,
    cityId: world.torontoId,
    regularPrice: '6.99',
    salePrice: '4.99',
    expiryDate: torontoDate(10),
  });
  const bakeryRetailer = await createRetailer(app, admin.auth, { name: 'Corner Bakery', enabled: true });
  await createStore(app, admin.auth, bakeryRetailer.id, world.torontoId, { name: 'Corner Bakery Annex' });
  const breadDeal = await createDeal(app, admin.auth, world, {
    publish: true,
    productId: bread.id,
    retailerId: bakeryRetailer.id,
    scope: 'city',
    storeId: null,
    cityId: world.torontoId,
    regularPrice: null,
    salePrice: '2.49',
    expiryDate: null,
  });
  return { milk, yogurtDeal, breadDeal, yogurt, bread, bakeryRetailer };
}

describe('the deals page (spec 10)', () => {
  it('lists live offers with everything a deal card needs', async () => {
    const { milk } = await threeOffers();
    const res = await get('/deals', { sort: 'price_asc' }).expect(200);
    expect(res.headers['cache-control']).toMatch(/^public/);
    expect(res.body.meta.totalItems).toBe(3);
    const card = res.body.data.find((deal: { id: string }) => deal.id === milk.id);
    expect(card).toMatchObject({
      currencyCode: 'CAD',
      regularPriceMinor: 549,
      salePriceMinor: 399,
      discountPercentage: 27.32,
      unitPrice: { amount: '0.200', per: '100 mL' },
      expiryDate: torontoDate(2),
      lastVerifiedAt: expect.any(String),
      scope: 'store',
      placeLabel: world.store.name,
      store: { slug: world.store.slug, path: `/ca/ontario/toronto/stores/${world.store.slug}` },
      retailer: { slug: world.retailer.slug, name: world.retailer.name, logoUrl: null },
      product: { displayName: world.product.displayName, path: `/ca/ontario/toronto/products/${world.product.slug}`, category: { slug: 'dairy-and-eggs' } },
    });
  });

  it('filters by category, retailer, store, brand, discount, price, expiry, type and words', async () => {
    const { milk, yogurtDeal, breadDeal, bakeryRetailer } = await threeOffers();
    expect(ids(await get('/deals', { category: 'dairy-and-eggs', sort: 'price_asc' }))).toEqual([milk.id, yogurtDeal.id]);
    expect(ids(await get('/deals', { retailer: bakeryRetailer.slug }))).toEqual([breadDeal.id]);
    // A store shows its own offers and its retailer's offers for the whole city.
    expect(ids(await get('/deals', { store: world.store.slug, sort: 'price_asc' }))).toEqual([milk.id, yogurtDeal.id]);
    expect(ids(await get('/deals', { brand: 'Oikos' }))).toEqual([yogurtDeal.id]);
    expect(ids(await get('/deals', { minDiscount: 28 }))).toEqual([yogurtDeal.id]);
    expect(ids(await get('/deals', { maxPrice: '3', sort: 'price_asc' }))).toEqual([breadDeal.id]);
    expect(ids(await get('/deals', { expiresWithin: '3' }))).toEqual([milk.id]);
    expect(ids(await get('/deals', { dealType: 'multi_buy' }))).toEqual([]);
    expect(ids(await get('/deals', { q: 'gree yog' }))).toEqual([yogurtDeal.id]);
    await get('/deals', { category: 'not-a-category' }).expect(404);
    await get('/deals', { maxPrice: '3.999' }).expect(400);
  });

  it('sorts by price, discount, expiry, name and newest, with pagination', async () => {
    const { milk, yogurtDeal, breadDeal } = await threeOffers();
    expect(ids(await get('/deals', { sort: 'price_asc' }))).toEqual([breadDeal.id, milk.id, yogurtDeal.id]);
    expect(ids(await get('/deals', { sort: 'discount_desc' }))).toEqual([yogurtDeal.id, milk.id, breadDeal.id]);
    expect(ids(await get('/deals', { sort: 'expiring_soon' }))).toEqual([milk.id, yogurtDeal.id, breadDeal.id]);
    expect(ids(await get('/deals', { sort: 'newest' }))).toEqual([breadDeal.id, yogurtDeal.id, milk.id]);
    const page = await get('/deals', { sort: 'price_asc', pageSize: 2, page: 2 }).expect(200);
    expect(ids(page)).toEqual([yogurtDeal.id]);
    expect(page.body.meta).toMatchObject({ totalItems: 3, totalPages: 2, hasPreviousPage: true });
  });

  it('shows only current, published offers of visible retailers, stores and products', async () => {
    const live = await createDeal(app, admin.auth, world, { publish: true });
    await createDeal(app, admin.auth, world, { salePrice: '3.49' }); // pending review
    const upcoming = await createDeal(app, admin.auth, world, { publish: true, salePrice: '3.59', startDate: torontoDate(3), expiryDate: torontoDate(8) });
    expect(ids(await get('/deals'))).toEqual([live.id]);
    expect(ids(await get('/deals', { timing: 'upcoming' }))).toEqual([upcoming.id]);

    await request(app).patch(`/api/v1/admin/stores/${world.store.id}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    expect(ids(await get('/deals'))).toEqual([]);
    await request(app).patch(`/api/v1/admin/stores/${world.store.id}`).set('Authorization', admin.auth).send({ enabled: true }).expect(200);
    await request(app).patch(`/api/v1/admin/retailers/${world.retailer.id}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    expect(ids(await get('/deals'))).toEqual([]);
    await request(app).patch(`/api/v1/admin/retailers/${world.retailer.id}`).set('Authorization', admin.auth).send({ enabled: true }).expect(200);
    await request(app).patch(`/api/v1/admin/categories/${world.dairy}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    expect(ids(await get('/deals'))).toEqual([]);
  });

  it('never shows the deals of one country in another', async () => {
    await createDeal(app, admin.auth, world, { publish: true, scope: 'national', storeId: null });
    await enableUnitedStatesWithNewYorkCity();
    locationDirectory.invalidate();
    const nyc = await request(app).get('/api/v1/deals').query({ country: 'us', region: 'new-york', city: 'new-york-city' }).expect(200);
    expect(nyc.body.data).toEqual([]);
  });

  it('offers filter choices with counts', async () => {
    await threeOffers();
    const res = await get('/deals/facets').expect(200);
    expect(res.body.data.retailers.map((row: { name: string; count: number }) => [row.name, row.count])).toEqual([
      ['Corner Bakery', 1],
      [world.retailer.name, 2],
    ]);
    expect(res.body.data.categories.map((row: { slug: string; count: number }) => [row.slug, row.count])).toEqual([
      ['dairy-and-eggs', 2],
      ['bakery', 1],
    ]);
    expect(res.body.data.brands.map((row: { brand: string }) => row.brand)).toEqual(expect.arrayContaining(['Oikos', "Dempster's"]));
    expect(res.body.data.stores.map((row: { name: string }) => row.name)).toEqual(expect.arrayContaining([world.store.name, 'Corner Bakery Annex']));
  });
});

describe('home page sections (spec 9.3, 9.7, 9.8)', () => {
  it('builds featured, recent, top-discount and expiring-soon lists; member prices are never featured', async () => {
    const { milk, yogurtDeal, breadDeal } = await threeOffers();
    const member = await createDeal(app, admin.auth, world, { publish: true, promotionType: 'member_price', conditions: 'Members only', regularPrice: '9.99', salePrice: '2.99', confirmLargeDiscount: true });
    expect(ids(await get('/deals/collections/featured'))).toEqual([yogurtDeal.id, milk.id]);
    expect(ids(await get('/deals/collections/top-discounts'))).toEqual([member.id, yogurtDeal.id, milk.id]);
    expect(ids(await get('/deals/collections/recent'))[0]).toBe(member.id);
    expect(ids(await get('/deals/collections/expiring-soon'))).not.toContain(breadDeal.id);
    await get('/deals/collections/everything').expect(400);
  });
});

describe('product offers and price history (spec 12)', () => {
  it('lists current offers cheapest first, with the lowest price and spread; member prices apart', async () => {
    const cheaper = await createDeal(app, admin.auth, world, { publish: true, scope: 'city', storeId: null, cityId: world.torontoId, salePrice: '3.79' });
    const store = await createDeal(app, admin.auth, world, { publish: true });
    const member = await createDeal(app, admin.auth, world, { publish: true, promotionType: 'member_price', conditions: 'Members', salePrice: '2.99' });
    const res = await get(`/products/${world.product.slug}/offers`).expect(200);
    expect(res.body.data).toMatchObject({
      currencyCode: 'CAD',
      comparedPer: 'item',
      lowest: { dealId: cheaper.id, comparablePriceMinor: 379 },
      highest: { dealId: store.id, comparablePriceMinor: 399 },
      spreadMinor: 20,
    });
    expect(ids({ body: { data: res.body.data.offers } } as request.Response)).toEqual([cheaper.id, store.id]);
    expect(res.body.data.offers[0].placeLabel).toBe(`All ${world.retailer.name} stores in Toronto`);
    expect(res.body.data.memberOffers.map((offer: { id: string }) => offer.id)).toEqual([member.id]);
    await get('/products/not-a-product/offers').expect(404);
  });

  it('builds price history from verified observations only, saying when coverage is thin', async () => {
    const deal = await createDeal(app, admin.auth, world, { publish: true });
    let res = await get(`/products/${world.product.slug}/price-history`).expect(200);
    expect(res.body.data.coverage).toMatchObject({ observations: 1, distinctDays: 1, retailers: 1, sufficient: false });

    await PriceObservationModel.updateOne({ dealId: deal.id }, { $set: { observedAt: new Date(Date.now() - 3 * 86_400_000) } });
    await request(app).post(`/api/v1/admin/deals/${deal.id}/actions`).set('Authorization', admin.auth).send({ action: 'verify' }).expect(200);
    res = await get(`/products/${world.product.slug}/price-history`).expect(200);
    expect(res.body.data.coverage).toMatchObject({ observations: 2, distinctDays: 2, sufficient: true });
    expect(res.body.data.series).toEqual([
      expect.objectContaining({
        retailer: { id: world.retailer.id, name: world.retailer.name },
        store: { id: world.store.id, name: world.store.name },
        points: [expect.objectContaining({ comparablePriceMinor: 399, regularPriceMinor: 549 }), expect.objectContaining({ comparablePriceMinor: 399 })],
      }),
    ]);
  });
});

describe('search (spec 14)', () => {
  it('finds products with their best current offer, plus matching retailers and stores', async () => {
    const { yogurt, yogurtDeal } = await threeOffers();
    await createProduct(app, admin.auth, world.dairy, { name: 'Yogurt Drink', brand: 'Danone', size: '93 mL' });
    const res = await get('/search', { q: 'greek yogurt' }).expect(200);
    expect(res.body.data.products[0]).toMatchObject({ product: { id: yogurt.id }, bestOffer: { id: yogurtDeal.id }, offerCount: 1 });
    expect(res.body.meta.totalItems).toBe(1);

    const byName = await get('/search', { q: 'yog' }).expect(200);
    // Same word matches: the product with a current offer ranks first.
    expect(byName.body.data.products.map((item: { product: { name: string } }) => item.product.name)).toEqual(['Greek Yogurt', 'Yogurt Drink']);

    const stores = await get('/search', { q: 'corner' }).expect(200);
    expect(stores.body.data.retailers.map((retailer: { name: string }) => retailer.name)).toEqual(['Corner Bakery']);
    expect(stores.body.data.stores.map((store: { name: string }) => store.name)).toEqual(['Corner Bakery Annex']);
    await get('/search', { q: '' }).expect(400);
  });

  it('compares by-weight offers per kg when picking the best offer', async () => {
    const bananas = await createProduct(app, admin.auth, world.dairy, { name: 'Bananas', brand: null, soldBy: 'weight', size: null });
    const perKg = { productId: bananas.id, regularPrice: null, expiryDate: null };
    // $1.50/kg is cheaper than $0.79/lb ($1.74/kg), although 0.79 < 1.50.
    await createDeal(app, admin.auth, world, { ...perKg, publish: true, priceUnit: 'lb', salePrice: '0.79' });
    const kg = await createDeal(app, admin.auth, world, { ...perKg, publish: true, priceUnit: 'kg', salePrice: '1.50', scope: 'city', storeId: null, cityId: world.torontoId });
    const res = await get('/search', { q: 'bananas' }).expect(200);
    expect(res.body.data.products).toEqual([expect.objectContaining({ bestOffer: expect.objectContaining({ id: kg.id, priceUnit: 'kg' }), offerCount: 2 })]);
  });

  it('suggests products and categories as people type', async () => {
    await threeOffers();
    await createCategory(app, admin.auth, { name: 'Yogurts', parentId: world.dairy });
    const res = await get('/search/suggest', { q: 'yog' }).expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ type: 'product', label: 'Oikos Greek Yogurt', detail: '650 g', path: expect.stringMatching(/\/products\//) }),
      expect.objectContaining({ type: 'category', label: 'Yogurts', path: '/ca/ontario/toronto/categories/yogurts' }),
    ]);
    expect((await get('/search/suggest', { q: 'y' }).expect(200)).body.data).toEqual([]);
  });
});
