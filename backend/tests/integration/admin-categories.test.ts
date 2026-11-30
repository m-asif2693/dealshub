import { existsSync } from 'node:fs';
import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { CategoryModel } from '../../src/modules/categories/category.model';
import { getStorage, LocalStorageDriver, thumbnailKey } from '../../src/modules/media/storage';
import { ProductModel } from '../../src/modules/products/product.model';
import { type SignedIn, signInAs } from '../helpers/auth';
import { categoryIdBySlug, createCategory, createProduct, testPng } from '../helpers/catalogue';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';

const app = createApp();
let admin: SignedIn;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  admin = await signInAs(app, 'admin');
});
afterAll(disconnectTestDatabase);

describe('category access control', () => {
  it('requires a staff session and lets reviewers read only', async () => {
    await request(app).get('/api/v1/admin/categories').expect(401);
    const shopper = await signInAs(app, 'user');
    await request(app).get('/api/v1/admin/categories').set('Authorization', shopper.auth).expect(403);
    const reviewer = await signInAs(app, 'data_reviewer');
    await request(app).get('/api/v1/admin/categories').set('Authorization', reviewer.auth).expect(200);
    await request(app).post('/api/v1/admin/categories').set('Authorization', reviewer.auth).send({ name: 'Nope' }).expect(403);
  });
});

describe('the category tree', () => {
  it('starts with the 14 top-level categories suggested by the specification, in order', async () => {
    const res = await request(app).get('/api/v1/admin/categories').set('Authorization', admin.auth).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data.map((node: { name: string }) => node.name)).toEqual([
      'Fruits & Vegetables',
      'Dairy & Eggs',
      'Meat & Poultry',
      'Seafood',
      'Bakery',
      'Beverages',
      'Snacks',
      'Frozen Foods',
      'Pantry',
      'Rice & Grains',
      'Cleaning Supplies',
      'Personal Care',
      'Baby Products',
      'Pet Supplies',
    ]);
    expect(res.body.data[1]).toMatchObject({
      slug: 'dairy-and-eggs',
      icon: 'milk',
      country: null,
      enabled: true,
      productCount: 0,
      children: [],
    });
  });

  it('never touches seeded categories that admins changed', async () => {
    await CategoryModel.updateOne({ slug: 'seafood' }, { $set: { name: 'Fish & Seafood', enabled: false } });
    const report = await seedCategories();
    expect(report).toEqual({ inserted: 0, updated: 0, unchanged: 14 });
    expect(await CategoryModel.findOne({ slug: 'seafood' }).lean()).toMatchObject({ name: 'Fish & Seafood', enabled: false });
  });

  it('creates subcategories under a top-level category and audits the change', async () => {
    const dairy = await categoryIdBySlug('dairy-and-eggs');
    const res = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Milk & Cream', parentId: dairy, icon: 'milk', description: ' Fresh milk and cream ' })
      .expect(201);
    expect(res.body.data).toMatchObject({
      slug: 'milk-and-cream',
      parent: { id: dairy, name: 'Dairy & Eggs' },
      description: 'Fresh milk and cream',
      effectiveEnabled: true,
    });
    const tree = await request(app).get('/api/v1/admin/categories').set('Authorization', admin.auth).expect(200);
    const dairyNode = tree.body.data.find((node: { id: string }) => node.id === dairy);
    expect(dairyNode.childCount).toBe(1);
    expect(dairyNode.children[0].name).toBe('Milk & Cream');
    expect(await AuditLogModel.countDocuments({ action: 'category.created', entityId: res.body.data.id })).toBe(1);
  });

  it('keeps the tree two levels deep', async () => {
    const milk = await createCategory(app, admin.auth, { name: 'Milk', parentId: await categoryIdBySlug('dairy-and-eggs') });
    const res = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Chocolate Milk', parentId: milk.id })
      .expect(400);
    expect(res.body.error.details[0]).toMatchObject({ path: 'body.parentId', message: expect.stringMatching(/top-level/) });

    // A category with subcategories cannot become a subcategory itself.
    const dairy = await categoryIdBySlug('dairy-and-eggs');
    const bakery = await categoryIdBySlug('bakery');
    const move = await request(app).patch(`/api/v1/admin/categories/${dairy}`).set('Authorization', admin.auth).send({ parentId: bakery }).expect(400);
    expect(move.body.error.details[0].path).toBe('body.parentId');
  });

  it('validates names, URL names, icons and countries', async () => {
    const duplicate = await request(app).post('/api/v1/admin/categories').set('Authorization', admin.auth).send({ name: 'Bakery' }).expect(400);
    expect(duplicate.body.error.details[0]).toMatchObject({ path: 'body.slug', message: expect.stringMatching(/bakery/) });
    const icon = await request(app).post('/api/v1/admin/categories').set('Authorization', admin.auth).send({ name: 'Tea', icon: 'rocket' }).expect(400);
    expect(icon.body.error.details[0].path).toBe('body.icon');
    const country = await request(app).post('/api/v1/admin/categories').set('Authorization', admin.auth).send({ name: 'Tea', countryCode: 'FR' }).expect(400);
    expect(country.body.error.details[0].path).toBe('body.countryCode');
  });

  it('keeps country-specific branches consistent', async () => {
    const canadian = await createCategory(app, admin.auth, { name: 'Maple Products', countryCode: 'ca' });
    const usChild = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', admin.auth)
      .send({ name: 'Maple Syrup US', parentId: canadian.id, countryCode: 'US' })
      .expect(400);
    expect(usChild.body.error.details[0].message).toMatch(/exists only in CA/);
    await request(app).post('/api/v1/admin/categories').set('Authorization', admin.auth).send({ name: 'Maple Syrup', parentId: canadian.id }).expect(201);

    // A global category with products sold in the US cannot become Canada-only.
    const snacks = await categoryIdBySlug('snacks');
    await createProduct(app, admin.auth, snacks, { countryCodes: ['CA', 'US'] });
    const narrow = await request(app).patch(`/api/v1/admin/categories/${snacks}`).set('Authorization', admin.auth).send({ countryCode: 'CA' }).expect(400);
    expect(narrow.body.error.details[0].message).toMatch(/1 product in this category is sold outside CA/);
  });

  it('moves products along when a subcategory moves in the tree', async () => {
    const dairy = await categoryIdBySlug('dairy-and-eggs');
    const bakery = await categoryIdBySlug('bakery');
    const butter = await createCategory(app, admin.auth, { name: 'Butter', parentId: dairy });
    const product = await createProduct(app, admin.auth, butter.id);

    await request(app).patch(`/api/v1/admin/categories/${butter.id}`).set('Authorization', admin.auth).send({ parentId: bakery }).expect(200);
    let stored = await ProductModel.findById(product.id).lean();
    expect(stored?.categoryId.toString()).toBe(bakery);
    expect(stored?.subcategoryId?.toString()).toBe(butter.id);

    // Promoted to a top-level category: its products now sit directly in it.
    await request(app).patch(`/api/v1/admin/categories/${butter.id}`).set('Authorization', admin.auth).send({ parentId: null }).expect(200);
    stored = await ProductModel.findById(product.id).lean();
    expect(stored?.categoryId.toString()).toBe(butter.id);
    expect(stored?.subcategoryId).toBeNull();

    // And back under a parent.
    await request(app).patch(`/api/v1/admin/categories/${butter.id}`).set('Authorization', admin.auth).send({ parentId: dairy }).expect(200);
    stored = await ProductModel.findById(product.id).lean();
    expect(stored?.categoryId.toString()).toBe(dairy);
    expect(stored?.subcategoryId?.toString()).toBe(butter.id);
  });

  it('reorders categories among their siblings', async () => {
    const seafood = await categoryIdBySlug('seafood');
    await request(app).post(`/api/v1/admin/categories/${seafood}/move`).set('Authorization', admin.auth).send({ direction: 'up' }).expect(200);
    const tree = await request(app).get('/api/v1/admin/categories').set('Authorization', admin.auth).expect(200);
    expect(tree.body.data.slice(2, 4).map((node: { slug: string }) => node.slug)).toEqual(['seafood', 'meat-and-poultry']);
    expect(await AuditLogModel.findOne({ action: 'category.reordered' }).lean()).toMatchObject({
      previousValue: { position: 4 },
      newValue: { position: 3 },
    });
    // The first category cannot move further up.
    const fruits = await categoryIdBySlug('fruits-and-vegetables');
    const unchanged = await request(app).post(`/api/v1/admin/categories/${fruits}/move`).set('Authorization', admin.auth).send({ direction: 'up' }).expect(200);
    expect(unchanged.body.data.sortOrder).toBe(10);
  });

  it('deletes only empty categories', async () => {
    const dairy = await categoryIdBySlug('dairy-and-eggs');
    await createCategory(app, admin.auth, { name: 'Yogurt', parentId: dairy });
    const withChildren = await request(app).delete(`/api/v1/admin/categories/${dairy}`).set('Authorization', admin.auth).expect(409);
    expect(withChildren.body.error.message).toMatch(/1 subcategory/);

    const pantry = await categoryIdBySlug('pantry');
    await createProduct(app, admin.auth, pantry);
    const withProducts = await request(app).delete(`/api/v1/admin/categories/${pantry}`).set('Authorization', admin.auth).expect(409);
    expect(withProducts.body.error.message).toMatch(/1 product uses this category/);

    const pets = await categoryIdBySlug('pet-supplies');
    await request(app).delete(`/api/v1/admin/categories/${pets}`).set('Authorization', admin.auth).expect(200);
    expect(await CategoryModel.exists({ slug: 'pet-supplies' })).toBeNull();
    expect(await AuditLogModel.countDocuments({ action: 'category.deleted', entityId: pets })).toBe(1);
  });

  it('stores a category image only with a recorded permission, in two renditions', async () => {
    const bakery = await categoryIdBySlug('bakery');
    const missingPermission = await request(app)
      .post(`/api/v1/admin/categories/${bakery}/image`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'own_photo')
      .attach('image', await testPng(), 'bread.png')
      .expect(400);
    expect(missingPermission.body.error.details[0].path).toBe('body.permissionConfirmed');

    const res = await request(app)
      .post(`/api/v1/admin/categories/${bakery}/image`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'own_photo')
      .field('permissionConfirmed', 'true')
      .field('sourceUrl', 'https://example.com/photos/bread')
      .attach('image', await testPng(2000, 1000), 'bread.png')
      .expect(200);
    expect(res.body.data.image).toMatchObject({
      width: 1000,
      height: 500,
      thumbnailWidth: 320,
      thumbnailHeight: 160,
      permissionBasis: 'own_photo',
      sourceUrl: 'https://example.com/photos/bread',
    });
    const stored = await CategoryModel.findById(bakery).lean();
    const storage = getStorage();
    if (!(storage instanceof LocalStorageDriver) || !stored?.image) throw new Error('expected local storage and an image');
    expect(existsSync(storage.absolutePath(stored.image.key))).toBe(true);
    expect(existsSync(storage.absolutePath(thumbnailKey(stored.image.key)))).toBe(true);

    await request(app).delete(`/api/v1/admin/categories/${bakery}/image`).set('Authorization', admin.auth).expect(200);
    expect(existsSync(storage.absolutePath(stored.image.key))).toBe(false);
    expect(existsSync(storage.absolutePath(thumbnailKey(stored.image.key)))).toBe(false);
  });

  it('rejects files that are not images', async () => {
    const bakery = await categoryIdBySlug('bakery');
    const res = await request(app)
      .post(`/api/v1/admin/categories/${bakery}/image`)
      .set('Authorization', admin.auth)
      .field('permissionBasis', 'own_photo')
      .field('permissionConfirmed', 'true')
      .attach('image', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image.svg')
      .expect(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
});
