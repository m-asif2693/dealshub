import { existsSync } from 'node:fs';
import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { getStorage, LocalStorageDriver, thumbnailKey } from '../../src/modules/media/storage';
import { MatchReviewModel } from '../../src/modules/match-reviews/match-review.model';
import { ProductModel } from '../../src/modules/products/product.model';
import { ProductRepository } from '../../src/modules/products/product.repository';
import { type SignedIn, signInAs } from '../helpers/auth';
import { categoryIdBySlug, createCategory, createProduct, productPayload, testPng } from '../helpers/catalogue';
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

function post(body: Record<string, unknown>) {
  return request(app).post('/api/v1/admin/products').set('Authorization', admin.auth).send(body);
}

describe('product access control', () => {
  it('lets reviewers read the catalogue but not change it', async () => {
    const reviewer = await signInAs(app, 'data_reviewer');
    await request(app).get('/api/v1/admin/products').set('Authorization', reviewer.auth).expect(200);
    await request(app).post('/api/v1/admin/products').set('Authorization', reviewer.auth).send(productPayload(dairy)).expect(403);
    await request(app).get('/api/v1/admin/products').expect(401);
  });
});

describe('creating products', () => {
  it('normalises size, barcodes and brand, and builds a readable URL name', async () => {
    const milk = await createCategory(app, admin.auth, { name: 'Milk', parentId: dairy });
    const res = await post({
      name: '2% Milk',
      brand: 'Natrel',
      categoryId: milk.id,
      size: '2L',
      barcodes: ['0 36000 29145 2', '036000291452'],
      countryCodes: ['ca'],
      attributes: { 'Fat content': '2%' },
      description: 'Partly skimmed milk',
      enabled: true,
    }).expect(201);

    expect(res.body.data).toMatchObject({
      slug: 'natrel-2-percent-milk-2-l',
      displayName: 'Natrel 2% Milk',
      category: { id: dairy, name: 'Dairy & Eggs' },
      subcategory: { id: milk.id, name: 'Milk' },
      soldBy: 'package',
      size: { display: '2 L', packCount: 1, quantity: 2, unit: 'l', unitLabel: 'L', net: { value: 2000, unit: 'ml', display: '2 L' } },
      barcodes: [{ code: '036000291452', format: 'UPC-A', gtin: '00036000291452' }],
      attributes: { fat_content: '2%' },
      countryCodes: ['CA'],
      identity: { brandKey: 'natrel', tokens: ['2%', 'milk'], flags: ['pct:2'] },
      publiclyVisible: true,
      hiddenReasons: [],
      publicPath: '/ca/ontario/toronto/products/natrel-2-percent-milk-2-l',
      merged: null,
      pendingReviewCount: 0,
    });
    const audit = await AuditLogModel.findOne({ action: 'product.created' }).lean();
    expect(audit?.newValue).toMatchObject({ name: 'Natrel 2% Milk', size: '2 L', barcodes: ['036000291452'] });
  });

  it('explains why a product is not on the website', async () => {
    const res = await post(productPayload(dairy, { enabled: false, countryCodes: ['US'] })).expect(201);
    expect(res.body.data.publiclyVisible).toBe(false);
    expect(res.body.data.hiddenReasons).toEqual(['Not enabled', 'Not sold in a country with a launched city yet']);
    expect(res.body.data.publicPath).toBeNull();
  });

  it('suffixes generated URL names that are taken', async () => {
    const first = await createProduct(app, admin.auth, dairy, { name: 'Large Eggs', brand: 'Burnbrae', size: '12 ct' });
    const second = await post(
      productPayload(dairy, { name: 'Large Eggs', brand: 'Burnbrae', size: '12 ct', distinctFrom: [first.id], soldBy: 'package' }),
    ).expect(201);
    expect(first.slug).toBe('burnbrae-large-eggs-12-ct');
    expect(second.body.data.slug).toBe('burnbrae-large-eggs-12-ct-2');
  });

  it('validates sizes against how the product is sold', async () => {
    const noSize = await post(productPayload(dairy, { size: '' })).expect(400);
    expect(noSize.body.error.details[0]).toMatchObject({ path: 'body.size', message: expect.stringMatching(/package size/) });
    const badSize = await post(productPayload(dairy, { size: 'large' })).expect(400);
    expect(badSize.body.error.details[0].message).toMatch(/Use a size like/);
    const weightWithSize = await post(productPayload(dairy, { soldBy: 'weight', size: '1 kg' })).expect(400);
    expect(weightWithSize.body.error.details[0].path).toBe('body.size');
    const byWeight = await post(productPayload(dairy, { name: 'Bananas', brand: null, soldBy: 'weight', size: null })).expect(201);
    expect(byWeight.body.data).toMatchObject({ soldBy: 'weight', size: null });
  });

  it('rejects invalid, in-store and already used barcodes', async () => {
    const checkDigit = await post(productPayload(dairy, { barcodes: ['036000291453'] })).expect(400);
    expect(checkDigit.body.error.details[0]).toMatchObject({ path: 'body.barcodes.0', message: expect.stringMatching(/check digit/) });
    const inStore = await post(productPayload(dairy, { barcodes: ['212345678909'] })).expect(400);
    expect(inStore.body.error.details[0].message).toMatch(/in-store, coupon or variable-weight/);

    await createProduct(app, admin.auth, dairy, { name: 'Cola', brand: 'Coca-Cola', size: '2 L', barcodes: ['036000291452'] });
    const taken = await post(productPayload(dairy, { barcodes: ['4006381333931', '0036000291452'] })).expect(400);
    expect(taken.body.error.details[0]).toMatchObject({
      path: 'body.barcodes.1',
      message: expect.stringMatching(/already belongs to "Coca-Cola Cola"/),
    });
  });

  it('checks categories, countries and attributes', async () => {
    const unknownCategory = await post(productPayload('5f0000000000000000000000')).expect(400);
    expect(unknownCategory.body.error.details[0].path).toBe('body.categoryId');

    const canadian = await createCategory(app, admin.auth, { name: 'Maple Products', countryCode: 'CA' });
    const usProduct = await post(productPayload(canadian.id, { countryCodes: ['CA', 'US'] })).expect(400);
    expect(usProduct.body.error.details[0]).toMatchObject({ path: 'body.countryCodes', message: expect.stringMatching(/exists only in CA/) });

    const noCountry = await post(productPayload(dairy, { countryCodes: [] })).expect(400);
    expect(noCountry.body.error.details[0].path).toBe('body.countryCodes');

    const badAttribute = await post(productPayload(dairy, { attributes: { '2 fat': 'x' } })).expect(400);
    expect(badAttribute.body.error.details[0].path).toBe('body.attributes.2 fat');
    const emptyValue = await post(productPayload(dairy, { attributes: { flavour: '   ' } })).expect(400);
    expect(emptyValue.body.error.details[0].message).toMatch(/Give "flavour" a value/);
    const twice = await post(productPayload(dairy, { attributes: { 'Fat content': '2%', fat_content: '1%' } })).expect(400);
    expect(twice.body.error.details[0].message).toMatch(/appears twice/);
    const tooMany = Object.fromEntries(Array.from({ length: 16 }, (_, index) => [`attribute_${index}`, 'x']));
    const many = await post(productPayload(dairy, { attributes: tooMany })).expect(400);
    expect(many.body.error.details[0].message).toMatch(/at most 15 attributes/);
    const normalized = await post(productPayload(dairy, { attributes: { 'Milk-Type ': '  partly   skimmed ' } })).expect(201);
    expect(normalized.body.data.attributes).toEqual({ milk_type: 'partly skimmed' });
  });
});

describe('duplicate detection (spec 5.3)', () => {
  it('stops a probable duplicate until the admin confirms it is different', async () => {
    const existing = await createProduct(app, admin.auth, dairy, { name: 'Natrel 2% Milk', brand: 'Natrel', size: '2 L' });

    const attempt = await post(productPayload(dairy, { name: '2 % Milk', brand: 'NATREL', size: '2000 mL' })).expect(409);
    expect(attempt.body.error.code).toBe('POSSIBLE_DUPLICATE');
    expect(attempt.body.error.context.candidates).toEqual([
      expect.objectContaining({
        product: expect.objectContaining({ id: existing.id, displayName: 'Natrel 2% Milk', size: '2 L', adminPath: `/admin/products/${existing.id}` }),
        verdict: 'exact',
        method: 'normalized_identity',
        // Worded from the new product's side: what the admin typed first.
        reasons: expect.arrayContaining(['Same brand (NATREL)', 'Same size (2000 mL = 2 L)', 'Same name after normalisation']),
      }),
    ]);
    expect(await ProductModel.countDocuments({})).toBe(1);

    const confirmed = await post(productPayload(dairy, { name: '2 % Milk', brand: 'NATREL', size: '2000 mL', distinctFrom: [existing.id] })).expect(201);
    const decision = await MatchReviewModel.findOne({}).lean();
    expect(decision).toMatchObject({ status: 'distinct', source: 'product_created', verdict: 'exact' });
    expect(decision?.resolvedBy?.toString()).toBe(admin.user._id.toString());
    expect([decision?.productId.toString(), decision?.candidateId.toString()].sort()).toEqual([existing.id, confirmed.body.data.id].sort());
  });

  it('lets clearly different variants through (organic, other size, other brand)', async () => {
    await createProduct(app, admin.auth, dairy, { name: '2% Milk', brand: 'Natrel', size: '2 L' });
    await post(productPayload(dairy, { name: 'Organic 2% Milk', brand: 'Natrel', size: '2 L' })).expect(201);
    await post(productPayload(dairy, { name: '2% Milk', brand: 'Natrel', size: '4 L' })).expect(201);
    await post(productPayload(dairy, { name: '2% Milk', brand: 'Lactantia', size: '2 L' })).expect(201);
  });

  it('raises a review when an edit makes a product look like another one', async () => {
    const original = await createProduct(app, admin.auth, dairy, { name: 'Greek Yogurt Plain', brand: 'Oikos', size: '650 g' });
    const other = await createProduct(app, admin.auth, dairy, { name: 'Vanilla Yogurt', brand: 'Oikos', size: '650 g' });
    const res = await request(app)
      .patch(`/api/v1/admin/products/${other.id}`)
      .set('Authorization', admin.auth)
      .send({ name: 'Plain Greek Yoghurt' })
      .expect(200);
    expect(res.body.meta).toEqual({ reviewsRaised: 1 });
    expect(res.body.data.pendingReviewCount).toBe(1);
    const review = await MatchReviewModel.findOne({}).lean();
    expect(review).toMatchObject({ status: 'pending', source: 'product_updated' });
    expect(review?.candidateId.toString()).toBe(original.id);
  });
});

describe('editing products', () => {
  it('updates fields, keeps the URL name and drops the size when selling by weight', async () => {
    const product = await createProduct(app, admin.auth, dairy, { name: 'Cheddar', brand: 'Black Diamond', size: '400 g' });
    const res = await request(app)
      .patch(`/api/v1/admin/products/${product.id}`)
      .set('Authorization', admin.auth)
      .send({ name: 'Old Cheddar', soldBy: 'weight' })
      .expect(200);
    expect(res.body.data).toMatchObject({ name: 'Old Cheddar', slug: product.slug, soldBy: 'weight', size: null });
    const audit = await AuditLogModel.findOne({ action: 'product.updated' }).lean();
    expect(Object.keys(audit?.newValue ?? {}).sort()).toEqual(['name', 'size', 'soldBy']);
  });

  it('archives, restores and refuses to enable archived products', async () => {
    const product = await createProduct(app, admin.auth, dairy);
    const archived = await request(app).post(`/api/v1/admin/products/${product.id}/archive`).set('Authorization', admin.auth).expect(200);
    expect(archived.body.data).toMatchObject({ archived: true, enabled: false, hiddenReasons: ['Archived', 'Not enabled'] });
    await request(app).patch(`/api/v1/admin/products/${product.id}`).set('Authorization', admin.auth).send({ enabled: true }).expect(409);
    const restored = await request(app).post(`/api/v1/admin/products/${product.id}/restore`).set('Authorization', admin.auth).expect(200);
    expect(restored.body.data).toMatchObject({ archived: false, enabled: false });
  });

  it('deletes products and their image files', async () => {
    const product = await createProduct(app, admin.auth, dairy);
    await request(app)
      .post(`/api/v1/admin/products/${product.id}/image`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'manufacturer_provided')
      .field('permissionConfirmed', 'true')
      .attach('image', await testPng(), 'pack.png')
      .expect(200);
    const stored = await ProductModel.findById(product.id).lean();
    const storage = getStorage();
    if (!(storage instanceof LocalStorageDriver) || !stored?.image) throw new Error('expected local storage and an image');
    const key = stored.image.key;
    expect(existsSync(storage.absolutePath(key))).toBe(true);

    await request(app).delete(`/api/v1/admin/products/${product.id}`).set('Authorization', admin.auth).expect(200);
    expect(await ProductModel.exists({ _id: product.id })).toBeNull();
    expect(existsSync(storage.absolutePath(key))).toBe(false);
    expect(existsSync(storage.absolutePath(thumbnailKey(key)))).toBe(false);
    expect(await AuditLogModel.countDocuments({ action: 'product.deleted' })).toBe(1);
  });

  it('limits image uploads to 5 MB', async () => {
    const product = await createProduct(app, admin.auth, dairy);
    const res = await request(app)
      .post(`/api/v1/admin/products/${product.id}/image`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'own_photo')
      .field('permissionConfirmed', 'true')
      .attach('image', Buffer.alloc(5 * 1024 * 1024 + 10, 1), 'huge.png')
      .expect(413);
    expect(res.body.error.message).toBe('The file is too large (maximum 5 MB)');
  });
});

describe('merging confirmed duplicates (spec 21.6)', () => {
  it('moves barcodes, countries and the image to the product kept and retires the duplicate', async () => {
    const kept = await createProduct(app, admin.auth, dairy, { name: 'Butter Salted', brand: 'Gay Lea', size: '454 g', barcodes: ['036000291452'] });
    const duplicate = await createProduct(app, admin.auth, dairy, {
      name: 'Salted Butter Block',
      brand: 'Gaylea',
      size: '1 lb',
      barcodes: ['4006381333931'],
      countryCodes: ['CA', 'US'],
      description: 'Creamy salted butter',
    });
    await request(app)
      .post(`/api/v1/admin/products/${duplicate.id}/image`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'own_photo')
      .field('permissionConfirmed', 'true')
      .attach('image', await testPng(), 'butter.png')
      .expect(200);

    const res = await request(app)
      .post(`/api/v1/admin/products/${duplicate.id}/merge`)
      .set('Authorization', admin.auth)
      .send({ targetId: kept.id })
      .expect(200);
    expect(res.body.data).toMatchObject({
      id: kept.id,
      barcodes: [expect.objectContaining({ code: '036000291452' }), expect.objectContaining({ code: '4006381333931' })],
      countryCodes: ['CA', 'US'],
      description: 'Creamy salted butter',
      image: expect.objectContaining({ permissionBasis: 'own_photo' }),
      mergedFromCount: 1,
    });

    const retired = await request(app).get(`/api/v1/admin/products/${duplicate.id}`).set('Authorization', admin.auth).expect(200);
    expect(retired.body.data).toMatchObject({
      barcodes: [],
      enabled: false,
      archived: true,
      image: null,
      merged: { into: { id: kept.id, name: 'Gay Lea Butter Salted' } },
      hiddenReasons: ['Merged into another product'],
    });
    expect(await AuditLogModel.countDocuments({ action: 'product.merged', entityId: duplicate.id })).toBe(1);
    expect(await AuditLogModel.findOne({ action: 'product.merge_received', entityId: kept.id }).lean()).toMatchObject({
      newValue: { barcodesAdded: ['4006381333931'], countriesAdded: ['US'], imageMoved: true },
    });

    // Merged products are read-only and cannot be merged again or deleted out from under the kept one.
    await request(app).patch(`/api/v1/admin/products/${duplicate.id}`).set('Authorization', admin.auth).send({ name: 'Something else' }).expect(409);
    await request(app).post(`/api/v1/admin/products/${duplicate.id}/merge`).set('Authorization', admin.auth).send({ targetId: kept.id }).expect(409);
    const deleteKept = await request(app).delete(`/api/v1/admin/products/${kept.id}`).set('Authorization', admin.auth).expect(409);
    expect(deleteKept.body.error.message).toMatch(/Archive it instead/);
  });

  it('puts the duplicate back when updating the product kept fails (no transactions locally)', async () => {
    const kept = await createProduct(app, admin.auth, dairy, { barcodes: ['036000291452'] });
    const duplicate = await createProduct(app, admin.auth, dairy, { barcodes: ['4006381333931'] });
    const original = ProductRepository.prototype.updateById;
    let calls = 0;
    jest.spyOn(ProductRepository.prototype, 'updateById').mockImplementation(function (this: ProductRepository, ...args) {
      calls += 1;
      // 1st call retires the duplicate, 2nd updates the product kept: make that one fail.
      if (calls === 2) return Promise.reject(new Error('write conflict'));
      return original.apply(this, args);
    });

    await request(app).post(`/api/v1/admin/products/${duplicate.id}/merge`).set('Authorization', admin.auth).send({ targetId: kept.id }).expect(500);
    jest.restoreAllMocks();

    const restored = await ProductModel.findById(duplicate.id).lean();
    expect(restored).toMatchObject({ mergedIntoId: null, mergedAt: null, archivedAt: null, enabled: true });
    expect(restored?.barcodes.map((barcode) => barcode.code)).toEqual(['4006381333931']);
    expect((await ProductModel.findById(kept.id).lean())?.barcodes.map((barcode) => barcode.code)).toEqual(['036000291452']);
    expect(await AuditLogModel.countDocuments({ action: 'product.merged' })).toBe(0);
  });

  it('refuses to merge a product into itself or into an archived product', async () => {
    const a = await createProduct(app, admin.auth, dairy);
    const b = await createProduct(app, admin.auth, dairy);
    await request(app).post(`/api/v1/admin/products/${a.id}/merge`).set('Authorization', admin.auth).send({ targetId: a.id }).expect(400);
    await request(app).post(`/api/v1/admin/products/${b.id}/archive`).set('Authorization', admin.auth).expect(200);
    const res = await request(app).post(`/api/v1/admin/products/${a.id}/merge`).set('Authorization', admin.auth).send({ targetId: b.id }).expect(409);
    expect(res.body.error.message).toMatch(/is archived/);
  });
});

describe('finding products', () => {
  it('searches by name, brand or barcode and filters by category and status', async () => {
    const milk = await createCategory(app, admin.auth, { name: 'Milk', parentId: dairy });
    const natrel = await createProduct(app, admin.auth, milk.id, { name: '2% Milk', brand: 'Natrel', size: '2 L', barcodes: ['036000291452'] });
    await createProduct(app, admin.auth, await categoryIdBySlug('bakery'), { name: 'White Bread', brand: "Dempster's", size: '675 g' });
    const archived = await createProduct(app, admin.auth, dairy, { name: 'Eggnog', brand: 'Natrel', size: '1 L' });
    await request(app).post(`/api/v1/admin/products/${archived.id}/archive`).set('Authorization', admin.auth).expect(200);

    const list = (query: Record<string, string>) => request(app).get('/api/v1/admin/products').query(query).set('Authorization', admin.auth).expect(200);
    expect((await list({ q: 'natrel' })).body.data.map((p: { id: string }) => p.id)).toEqual([natrel.id]);
    expect((await list({ q: '0 36000 29145 2' })).body.data.map((p: { id: string }) => p.id)).toEqual([natrel.id]);
    expect((await list({ categoryId: dairy })).body.data.map((p: { id: string }) => p.id)).toEqual([natrel.id]);
    expect((await list({ status: 'archived' })).body.data.map((p: { id: string }) => p.id)).toEqual([archived.id]);
    expect((await list({ status: 'all' })).body.meta.totalItems).toBe(3);
  });

  it('suggests brand spellings already in use', async () => {
    await createProduct(app, admin.auth, dairy, { name: 'Milk', brand: 'Natrel', size: '1 L' });
    await createProduct(app, admin.auth, dairy, { name: 'Cream', brand: 'Natrel', size: '473 mL' });
    await createProduct(app, admin.auth, dairy, { name: 'Butter', brand: 'Lactantia', size: '454 g' });
    const all = await request(app).get('/api/v1/admin/products/brands').set('Authorization', admin.auth).expect(200);
    expect(all.body.data).toEqual([
      { brand: 'Natrel', productCount: 2 },
      { brand: 'Lactantia', productCount: 1 },
    ]);
    const filtered = await request(app).get('/api/v1/admin/products/brands').query({ q: 'lac' }).set('Authorization', admin.auth).expect(200);
    expect(filtered.body.data).toEqual([{ brand: 'Lactantia', productCount: 1 }]);
  });
});

describe('match preview (how retailer listings would match)', () => {
  it('handles the specification examples and brand/size/barcode detection', async () => {
    const generic = await createProduct(app, admin.auth, dairy, { name: 'Milk', brand: null, size: '2 L' });
    const natrel = await createProduct(app, admin.auth, dairy, { name: '2% Milk', brand: 'Natrel', size: '2 L', barcodes: ['036000291452'] });
    const preview = (body: Record<string, unknown>) =>
      request(app).post('/api/v1/admin/products/match-preview').set('Authorization', admin.auth).send(body).expect(200);

    const dairyMilk = await preview({ name: 'Dairy Milk 2 Litres' });
    expect(dairyMilk.body.data).toMatchObject({
      input: { size: { display: '2 L' }, sizeSource: 'name', brand: null },
      decision: 'needs_review',
    });
    expect(dairyMilk.body.data.matches[0]).toMatchObject({ product: { id: generic.id }, verdict: 'probable' });

    const listing = await preview({ name: 'Natrel 2% Milk 2L' });
    expect(listing.body.data).toMatchObject({ input: { brand: 'Natrel', brandDetected: true }, decision: 'matched' });
    expect(listing.body.data.matches[0]).toMatchObject({ product: { id: natrel.id }, verdict: 'exact', method: 'normalized_identity' });

    const scanned = await preview({ name: 'Lait 2 %', barcode: '036000291452' });
    expect(scanned.body.data.decision).toBe('matched');
    expect(scanned.body.data.matches[0]).toMatchObject({ product: { id: natrel.id }, method: 'barcode' });

    const unknown = await preview({ name: 'Basmati Rice 2 kg' });
    expect(unknown.body.data).toMatchObject({ decision: 'no_match', matches: [] });

    // A brand added a moment ago is recognised at once (the brand cache is cleared on writes).
    await createProduct(app, admin.auth, dairy, { name: 'Oat Drink', brand: 'Oatly', size: '1.75 L' });
    const fresh = await preview({ name: 'Oatly Oat Drink 1.75L' });
    expect(fresh.body.data).toMatchObject({ input: { brand: 'Oatly', brandDetected: true }, decision: 'matched' });

    const badInput = await preview({ name: 'Milk', size: 'big', barcode: '123' });
    expect(badInput.body.data.input).toMatchObject({ sizeProblem: expect.stringMatching(/Use a size like/), barcodeProblem: expect.stringMatching(/8, 12, 13 or 14/) });
  });
});
