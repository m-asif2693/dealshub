import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { computeIdentity, searchTokens } from '../../src/modules/catalogue/normalization/identity';
import { MatchReviewModel } from '../../src/modules/match-reviews/match-review.model';
import { matchReviewService } from '../../src/modules/match-reviews/match-review.service';
import { ProductModel } from '../../src/modules/products/product.model';
import { ProductService } from '../../src/modules/products/product.service';
import { type SignedIn, signInAs } from '../helpers/auth';
import { categoryIdBySlug, createProduct } from '../helpers/catalogue';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';

const app = createApp();
let admin: SignedIn;
let dairy: string;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  admin = await signInAs(app, 'admin');
  dairy = await categoryIdBySlug('dairy-and-eggs');
});
afterAll(disconnectTestDatabase);

/** Two products that only became look-alikes after an edit, so a pending review exists. */
async function pendingPair() {
  const original = await createProduct(app, admin.auth, dairy, { name: 'Greek Yogurt Plain', brand: 'Oikos', size: '650 g', barcodes: ['036000291452'] });
  const edited = await createProduct(app, admin.auth, dairy, { name: 'Vanilla Yogurt', brand: 'Oikos', size: '650 g', barcodes: ['4006381333931'] });
  await request(app).patch(`/api/v1/admin/products/${edited.id}`).set('Authorization', admin.auth).send({ name: 'Plain Greek Yoghurt' }).expect(200);
  const review = await MatchReviewModel.findOne({ status: 'pending' }).lean();
  if (!review) throw new Error('expected a pending review');
  return { original, edited, reviewId: review._id.toString() };
}

/**
 * Inserts a product directly, the way a bulk import would, bypassing the duplicate check that
 * runs when staff create products.
 */
async function insertProductDirectly(name: string, brand: string, sizeDisplay: string, netValue: number) {
  return ProductModel.create({
    name,
    slug: `${name}-${brand}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    brand,
    description: null,
    categoryId: dairy,
    subcategoryId: null,
    soldBy: 'package',
    size: { packCount: 1, quantity: netValue, unit: 'g', netValue, netUnit: 'g', display: sizeDisplay },
    barcodes: [],
    attributes: {},
    countryCodes: ['CA'],
    image: null,
    identity: computeIdentity(name, brand),
    searchTokens: searchTokens(brand, name, sizeDisplay),
    enabled: true,
    archivedAt: null,
    mergedIntoId: null,
    mergedAt: null,
    createdBy: null,
    updatedBy: null,
  });
}

describe('the review queue', () => {
  it('lists pending reviews with both products, for every staff role', async () => {
    const { original, edited, reviewId } = await pendingPair();
    const reviewer = await signInAs(app, 'data_reviewer');
    const res = await request(app).get('/api/v1/admin/match-reviews').set('Authorization', reviewer.auth).expect(200);
    expect(res.body.meta.totalItems).toBe(1);
    expect(res.body.data[0]).toMatchObject({
      id: reviewId,
      status: 'pending',
      verdict: 'probable',
      source: 'product_updated',
      product: { id: edited.id, displayName: 'Oikos Plain Greek Yoghurt', size: '650 g', status: 'active' },
      candidate: { id: original.id, displayName: 'Oikos Greek Yogurt Plain', status: 'active' },
    });

    const detail = await request(app).get(`/api/v1/admin/match-reviews/${reviewId}`).set('Authorization', reviewer.auth).expect(200);
    expect(detail.body.data).toMatchObject({
      reasons: expect.arrayContaining(['Same brand (Oikos)', 'Same size (650 g)']),
      differences: ['Different barcodes'],
      current: { verdict: 'probable' },
      productDetails: { id: edited.id },
      candidateDetails: { id: original.id },
    });

    const shopper = await signInAs(app, 'user');
    await request(app).get('/api/v1/admin/match-reviews').set('Authorization', shopper.auth).expect(403);
    const forProduct = await request(app).get(`/api/v1/admin/match-reviews/for-product/${original.id}`).set('Authorization', admin.auth).expect(200);
    expect(forProduct.body.data.map((item: { id: string }) => item.id)).toEqual([reviewId]);
  });

  it('records "different products" decisions for good', async () => {
    const { reviewId } = await pendingPair();
    const reviewer = await signInAs(app, 'data_reviewer');
    const res = await request(app)
      .post(`/api/v1/admin/match-reviews/${reviewId}/resolve`)
      .set('Authorization', reviewer.auth)
      .send({ decision: 'distinct', note: 'Different recipes' })
      .expect(200);
    expect(res.body.data).toMatchObject({ status: 'distinct', resolutionNote: 'Different recipes', resolvedBy: { name: reviewer.user.name } });

    const again = await request(app).post(`/api/v1/admin/match-reviews/${reviewId}/resolve`).set('Authorization', admin.auth).send({ decision: 'distinct' }).expect(409);
    expect(again.body.error.message).toMatch(/already resolved/);

    const scan = await matchReviewService.runDuplicateScan();
    expect(scan.reviewsRaised).toBe(0);
    expect(await AuditLogModel.findOne({ action: 'match_review.resolved' }).lean()).toMatchObject({
      entityType: 'match_review',
      newValue: { status: 'distinct', note: 'Different recipes' },
    });
  });

  it('merges confirmed duplicates into the product the reviewer keeps', async () => {
    const { original, edited, reviewId } = await pendingPair();
    const reviewer = await signInAs(app, 'data_reviewer');

    const wrongKeep = await request(app)
      .post(`/api/v1/admin/match-reviews/${reviewId}/resolve`)
      .set('Authorization', reviewer.auth)
      .send({ decision: 'merge', keepProductId: '5f0000000000000000000000' })
      .expect(400);
    expect(wrongKeep.body.error.details[0].path).toBe('body.keepProductId');

    const res = await request(app)
      .post(`/api/v1/admin/match-reviews/${reviewId}/resolve`)
      .set('Authorization', reviewer.auth)
      .send({ decision: 'merge', keepProductId: original.id })
      .expect(200);
    expect(res.body.data).toMatchObject({ status: 'merged', keptProductId: original.id });

    const kept = await ProductModel.findById(original.id).lean();
    expect(kept?.barcodes.map((barcode) => barcode.code).sort()).toEqual(['036000291452', '4006381333931']);
    const retired = await ProductModel.findById(edited.id).lean();
    expect(retired?.mergedIntoId?.toString()).toBe(original.id);
    expect(await AuditLogModel.countDocuments({ action: 'product.merged', entityId: edited.id })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: 'match_review.resolved' })).toBe(1);
  });

  it('keeps the review open when the merge fails, and lists resolved reviews separately', async () => {
    const { original, reviewId } = await pendingPair();
    jest.spyOn(ProductService.prototype, 'merge').mockRejectedValueOnce(new Error('merge failed'));
    await request(app)
      .post(`/api/v1/admin/match-reviews/${reviewId}/resolve`)
      .set('Authorization', admin.auth)
      .send({ decision: 'merge', keepProductId: original.id })
      .expect(500);
    expect(await MatchReviewModel.findById(reviewId).lean()).toMatchObject({ status: 'pending', keptProductId: null, resolvedBy: null });

    await request(app).post(`/api/v1/admin/match-reviews/${reviewId}/resolve`).set('Authorization', admin.auth).send({ decision: 'distinct' }).expect(200);
    const resolved = await request(app).get('/api/v1/admin/match-reviews').query({ status: 'resolved' }).set('Authorization', admin.auth).expect(200);
    expect(resolved.body.data.map((item: { id: string }) => item.id)).toEqual([reviewId]);
    const pending = await request(app).get('/api/v1/admin/match-reviews').set('Authorization', admin.auth).expect(200);
    expect(pending.body.meta.totalItems).toBe(0);
  });

  it('closes open reviews when a product is archived and reopens them when it returns', async () => {
    const { edited, reviewId } = await pendingPair();
    await request(app).post(`/api/v1/admin/products/${edited.id}/archive`).set('Authorization', admin.auth).expect(200);
    expect(await MatchReviewModel.findById(reviewId).lean()).toMatchObject({ status: 'obsolete' });
    await request(app).post(`/api/v1/admin/products/${edited.id}/restore`).set('Authorization', admin.auth).expect(200);
    expect(await MatchReviewModel.findById(reviewId).lean()).toMatchObject({ status: 'pending' });
  });
});

describe('the duplicate scan job', () => {
  it('raises one review per new look-alike pair and is idempotent', async () => {
    await insertProductDirectly('Old Cheddar Cheese', 'Black Diamond', '400 g', 400);
    await insertProductDirectly('Cheddar Cheese Old', 'Black Diamond', '400 g', 400);
    await insertProductDirectly('Mozzarella', 'Black Diamond', '400 g', 400);

    const first = await matchReviewService.runDuplicateScan(2);
    expect(first).toMatchObject({ checked: 3, reviewsRaised: 1, identitiesRefreshed: 0 });
    const review = await MatchReviewModel.findOne({}).lean();
    expect(review).toMatchObject({ status: 'pending', source: 'duplicate_scan', verdict: 'exact' });

    const second = await matchReviewService.runDuplicateScan();
    expect(second).toMatchObject({ checked: 3, reviewsRaised: 0 });
  });

  it('refreshes identities built by older normalisation rules', async () => {
    const product = await insertProductDirectly('Homogenized Milk', 'Neilson', '4 L', 4000);
    await ProductModel.updateOne({ _id: product._id }, { $set: { identity: { version: 0, brandKey: null, tokens: ['stale'], flags: [] } } });
    const report = await matchReviewService.runDuplicateScan();
    expect(report.identitiesRefreshed).toBe(1);
    expect((await ProductModel.findById(product._id).lean())?.identity).toEqual({ version: 2, brandKey: 'neilson', tokens: ['milk', 'whole'], flags: [] });
  });

  it('reports that background jobs are unavailable without Redis', async () => {
    const status = await request(app).get('/api/v1/admin/match-reviews/scan').set('Authorization', admin.auth).expect(200);
    expect(status.body.data).toMatchObject({ available: false, state: 'unknown' });
    const res = await request(app).post('/api/v1/admin/match-reviews/scan').set('Authorization', admin.auth).expect(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    const shopper = await signInAs(app, 'user');
    await request(app).post('/api/v1/admin/match-reviews/scan').set('Authorization', shopper.auth).expect(403);
  });
});

describe('the dashboard overview', () => {
  it('counts categories, products and pending reviews', async () => {
    await pendingPair();
    const res = await request(app).get('/api/v1/admin/overview').set('Authorization', admin.auth).expect(200);
    expect(res.body.data).toMatchObject({
      categories: { total: 14, enabled: 14, topLevel: 14 },
      products: { total: 2, enabled: 2, archived: 0, merged: 0 },
      matchReviews: { pending: 1 },
    });
  });
});
