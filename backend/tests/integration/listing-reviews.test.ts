import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { DealModel } from '../../src/modules/deals/deal.model';
import { ListingReviewModel, SourceProductLinkModel } from '../../src/modules/listing-reviews/listing-review.models';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { type SignedIn, signInAs } from '../helpers/auth';
import { createProduct } from '../helpers/catalogue';
import { approvedSource, claimedRun, type CollectionWorld, collectionWorld, offer, sendRecords } from '../helpers/collection';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';

const app = createApp();
let superAdmin: SignedIn;
let admin: SignedIn;
let reviewer: SignedIn;
let world: CollectionWorld;
let source: { id: string; name: string };

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  superAdmin = await signInAs(app, 'super_admin');
  admin = await signInAs(app, 'admin');
  reviewer = await signInAs(app, 'data_reviewer');
  world = await collectionWorld(app, superAdmin.auth);
  source = await approvedSource(app, superAdmin.auth, world.retailer.id);
});
afterAll(disconnectTestDatabase);

const resolve = (auth: string, id: string, body: Record<string, unknown>) =>
  request(app).post(`/api/v1/admin/listing-reviews/${id}/resolve`).set('Authorization', auth).send(body);

/** A listing the matcher is unsure about: same brand and size as a product, but another word in the name. */
function uncertain(overrides: Record<string, unknown> = {}) {
  const brand = world.milk.displayName.replace(/ 2% Milk$/, '');
  return offer(world, { product: { externalProductId: 'sku-77', name: `${brand} Barista 2% Milk`, brand: null, size: '2 L', barcode: null }, ...overrides });
}

describe('collected listings that need a person (spec 5.3)', () => {
  it('holds offers for an uncertain listing; linking it releases them and remembers the link', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const res = await sendRecords(app, runId, [uncertain({ externalId: 'a' }), uncertain({ externalId: 'b', salePrice: '3.79' })]).expect(200);
    expect(res.body.data.results.map((r: { outcome: string }) => r.outcome)).toEqual(['held', 'held']);
    expect(res.body.data.results[0].reviewId).toBe(res.body.data.results[1].reviewId);
    const reviewId = res.body.data.results[0].reviewId;

    const list = await request(app).get('/api/v1/admin/listing-reviews').set('Authorization', reviewer.auth).expect(200);
    expect(list.body.meta.pending).toBe(1);
    expect(list.body.data[0]).toMatchObject({
      id: reviewId,
      status: 'pending',
      source: { id: source.id },
      listing: { name: expect.stringMatching(/Barista 2% Milk$/), size: '2 L' },
      heldOffers: [expect.objectContaining({ externalId: 'a', salePrice: '3.99' }), expect.objectContaining({ externalId: 'b', salePrice: '3.79' })],
    });
    expect(await DealModel.countDocuments({})).toBe(0);

    const linked = await resolve(reviewer.auth, reviewId, { decision: 'link', productId: world.milk.id }).expect(200);
    expect(linked.body.data).toMatchObject({ review: { status: 'linked', resolvedProduct: { id: world.milk.id } }, released: { created: 2 } });
    expect(await DealModel.countDocuments({ productId: world.milk.id, status: 'pending_review' })).toBe(2);
    await resolve(reviewer.auth, reviewId, { decision: 'ignore' }).expect(409);

    // Next time the same listing is matched at once.
    const next = await sendRecords(app, runId, [uncertain({ externalId: 'c', salePrice: '3.59' })]).expect(200);
    expect(next.body.data.results[0].outcome).toBe('created');
    expect(await SourceProductLinkModel.findOne({ sourceId: source.id }).lean()).toMatchObject({ method: 'reviewer', ignored: false });
    expect(await AuditLogModel.countDocuments({ action: 'listing_review.linked' })).toBe(1);
  });

  it('creates a catalogue product from a listing (admins only), or sets the listing aside', async () => {
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const unknown = offer(world, { product: { externalProductId: 'sku-9', name: 'Oat Drink Barista', brand: 'Oatly', size: '946 mL', barcode: null } });
    const held = await sendRecords(app, runId, [unknown]).expect(200);
    const reviewId = held.body.data.results[0].reviewId;
    const review = (await request(app).get(`/api/v1/admin/listing-reviews/${reviewId}`).set('Authorization', admin.auth).expect(200)).body.data;
    expect(review).toMatchObject({ decision: 'no_match', candidates: [] });

    const newProduct = { name: 'Oat Drink Barista', brand: 'Oatly', size: '946 mL', categoryId: world.dairy };
    await resolve(reviewer.auth, reviewId, { decision: 'create', product: newProduct }).expect(403);
    const created = await resolve(admin.auth, reviewId, { decision: 'create', product: newProduct }).expect(200);
    expect(created.body.data).toMatchObject({ review: { status: 'created', resolvedProduct: { displayName: 'Oatly Oat Drink Barista' } }, released: { created: 1 } });

    // A listing that is not a product DealsHub lists is set aside; its later offers are refused.
    const other = offer(world, { product: { externalProductId: 'gift-card', name: 'Gift card', brand: null, size: null, barcode: null } });
    const giftReview = (await sendRecords(app, runId, [other]).expect(200)).body.data.results[0].reviewId;
    await resolve(reviewer.auth, giftReview, { decision: 'ignore', note: 'Not a grocery product' }).expect(200);
    const later = await sendRecords(app, runId, [{ ...other, externalId: 'gift-2' }]).expect(200);
    expect(later.body.data.results[0]).toMatchObject({ outcome: 'rejected', reasons: [{ message: expect.stringMatching(/set this listing aside/) }] });
    expect(await ListingReviewModel.countDocuments({ status: 'pending' })).toBe(0);
  });

  it('points links of a merged duplicate to the product kept', async () => {
    const duplicate = await createProduct(app, admin.auth, world.dairy, { name: '2 Percent Milk', brand: 'Other Farm', size: '2 L' });
    const runId = await claimedRun(app, superAdmin.auth, source.id);
    const held = await sendRecords(app, runId, [uncertain()]).expect(200);
    await resolve(reviewer.auth, held.body.data.results[0].reviewId, { decision: 'link', productId: duplicate.id }).expect(200);
    await request(app).post(`/api/v1/admin/products/${duplicate.id}/merge`).set('Authorization', admin.auth).send({ targetId: world.milk.id }).expect(200);
    expect(await SourceProductLinkModel.findOne({ sourceId: source.id }).lean()).toMatchObject({ productId: expect.anything() });
    expect((await SourceProductLinkModel.findOne({ sourceId: source.id }).lean())!.productId!.toString()).toBe(world.milk.id);
  });
});

describe('brand aliases (OPEN_QUESTIONS #35)', () => {
  it('match a listing that spells the brand differently', async () => {
    const pc = await createProduct(app, admin.auth, world.dairy, { name: 'Blue Menu Greek Yogurt', brand: "President's Choice", size: '650 g' });
    const preview = (name: string) => request(app).post('/api/v1/admin/products/match-preview').set('Authorization', admin.auth).send({ name });
    expect((await preview('PC Blue Menu Greek Yogurt 650 g').expect(200)).body.data.decision).not.toBe('matched');

    await request(app).post('/api/v1/admin/brand-aliases').set('Authorization', reviewer.auth).send({ alias: 'PC', brand: "President's Choice" }).expect(403);
    const alias = await request(app).post('/api/v1/admin/brand-aliases').set('Authorization', admin.auth).send({ alias: 'PC', brand: "President's Choice" }).expect(201);
    await request(app).post('/api/v1/admin/brand-aliases').set('Authorization', admin.auth).send({ alias: 'pc', brand: 'Anything' }).expect(409);
    // Apostrophes and accents are already ignored: this is the same spelling, not an alias.
    await request(app).post('/api/v1/admin/brand-aliases').set('Authorization', admin.auth).send({ alias: 'Presidents Choice', brand: "President's Choice" }).expect(400);
    await request(app).post('/api/v1/admin/brand-aliases').set('Authorization', admin.auth).send({ alias: 'Le Choix du Président', brand: "President's Choice" }).expect(201);

    const matched = (await preview('PC Blue Menu Greek Yogurt 650 g').expect(200)).body.data;
    expect(matched).toMatchObject({ decision: 'matched', input: { brand: "President's Choice", brandDetected: true } });
    expect(matched.matches[0].product.id).toBe(pc.id);

    const list = await request(app).get('/api/v1/admin/brand-aliases').set('Authorization', reviewer.auth).expect(200);
    expect(list.body.data.map((row: { alias: string }) => row.alias).sort()).toEqual(['Le Choix du Président', 'PC']);
    await request(app).delete(`/api/v1/admin/brand-aliases/${alias.body.data.id}`).set('Authorization', admin.auth).expect(200);
  });
});
