import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { type SignedIn, signInAs } from '../helpers/auth';
import { categoryIdBySlug, createCategory, createProduct, TORONTO_QUERY } from '../helpers/catalogue';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { enableUnitedStatesWithNewYorkCity } from '../helpers/fixtures';

const app = createApp();
const NYC_QUERY = { country: 'us', region: 'new-york', city: 'new-york-city' };
let admin: SignedIn;
let dairy: string;
let milk: { id: string; slug: string };

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  admin = await signInAs(app, 'admin');
  dairy = await categoryIdBySlug('dairy-and-eggs');
  milk = await createCategory(app, admin.auth, { name: 'Milk', parentId: dairy });
});
afterAll(disconnectTestDatabase);

function get(path: string, query: Record<string, string | number> = {}) {
  return request(app).get(`/api/v1${path}`).query({ ...TORONTO_QUERY, ...query });
}

describe('public categories', () => {
  it('lists visible categories with product counts for the city', async () => {
    await createProduct(app, admin.auth, milk.id, { name: '2% Milk', brand: 'Natrel', size: '2 L' });
    await createProduct(app, admin.auth, dairy, { name: 'Large Eggs', brand: 'Burnbrae', size: '12 ct' });
    await createProduct(app, admin.auth, dairy, { name: 'Hidden Cream', brand: 'Natrel', size: '473 mL', enabled: false });
    const bakery = await categoryIdBySlug('bakery');
    await request(app).patch(`/api/v1/admin/categories/${bakery}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);

    const res = await get('/categories').expect(200);
    expect(res.headers['cache-control']).toMatch(/^public/);
    expect(res.body.data).toHaveLength(13);
    expect(res.body.data.some((category: { slug: string }) => category.slug === 'bakery')).toBe(false);
    const dairyDto = res.body.data.find((category: { slug: string }) => category.slug === 'dairy-and-eggs');
    expect(dairyDto).toMatchObject({
      name: 'Dairy & Eggs',
      path: '/ca/ontario/toronto/categories/dairy-and-eggs',
      icon: 'milk',
      image: null,
      productCount: 2,
      parent: null,
      subcategories: [{ slug: 'milk', path: '/ca/ontario/toronto/categories/milk', productCount: 1 }],
    });
  });

  it('hides products of disabled subcategories from the counts', async () => {
    await createProduct(app, admin.auth, milk.id);
    await request(app).patch(`/api/v1/admin/categories/${milk.id}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    const res = await get('/categories').expect(200);
    const dairyDto = res.body.data.find((category: { slug: string }) => category.slug === 'dairy-and-eggs');
    expect(dairyDto).toMatchObject({ productCount: 0, subcategories: [] });
  });

  it('shows one category with its parent, or answers 404 when it is hidden', async () => {
    const res = await get('/categories/milk').expect(200);
    expect(res.body.data).toMatchObject({ name: 'Milk', parent: { slug: 'dairy-and-eggs', name: 'Dairy & Eggs' }, subcategories: [] });
    await get('/categories/no-such-category').expect(404);
    await request(app).patch(`/api/v1/admin/categories/${dairy}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    await get('/categories/milk').expect(404);
    await get('/categories/dairy-and-eggs').expect(404);
  });

  it('keeps country-specific categories in their country', async () => {
    await createCategory(app, admin.auth, { name: 'Thanksgiving', countryCode: 'US' });
    await get('/categories/thanksgiving').expect(404);
    await enableUnitedStatesWithNewYorkCity();
    locationDirectory.invalidate();
    await request(app).get('/api/v1/categories/thanksgiving').query(NYC_QUERY).expect(200);
  });
});

describe('public products', () => {
  it('lists visible products, by category, with search and pagination', async () => {
    const natrel = await createProduct(app, admin.auth, milk.id, { name: '2% Milk', brand: 'Natrel', size: '2 L', barcodes: ['036000291452'] });
    const eggs = await createProduct(app, admin.auth, dairy, { name: 'Large Eggs', brand: 'Burnbrae', size: '12 ct' });
    const bread = await createProduct(app, admin.auth, await categoryIdBySlug('bakery'), { name: 'White Bread', brand: "Dempster's", size: '675 g' });
    await createProduct(app, admin.auth, dairy, { name: 'Draft', brand: 'Natrel', size: '1 L', enabled: false });
    await createProduct(app, admin.auth, dairy, { name: 'US Only Milk', brand: 'Horizon', size: '64 fl oz', countryCodes: ['US'] });

    const all = await get('/products').expect(200);
    expect(all.body.data.map((product: { id: string }) => product.id)).toEqual([natrel.id, eggs.id, bread.id]);
    expect(all.body.data[0]).toMatchObject({
      displayName: 'Natrel 2% Milk',
      path: '/ca/ontario/toronto/products/natrel-2-percent-milk-2-l',
      size: { display: '2 L' },
      category: { slug: 'dairy-and-eggs' },
      subcategory: { slug: 'milk' },
      image: null,
    });

    const ids = async (query: Record<string, string | number>) => (await get('/products', query).expect(200)).body.data.map((product: { id: string }) => product.id);
    expect(await ids({ category: 'dairy-and-eggs' })).toEqual([natrel.id, eggs.id]);
    expect(await ids({ category: 'milk' })).toEqual([natrel.id]);
    expect(await ids({ q: 'mil' })).toEqual([natrel.id]);
    expect(await ids({ q: 'NATREL 2' })).toEqual([natrel.id]);
    expect(await ids({ q: 'dempster' })).toEqual([bread.id]);
    expect(await ids({ q: '036000291452' })).toEqual([natrel.id]);
    expect(await ids({ q: 'chocolate' })).toEqual([]);

    const paged = await get('/products', { pageSize: 2, page: 2 }).expect(200);
    expect(paged.body.meta).toMatchObject({ page: 2, pageSize: 2, totalItems: 3, totalPages: 2, hasPreviousPage: true });
    await get('/products', { category: 'unknown-category' }).expect(404);
  });

  it('serves a product page with size, barcodes and attributes, but no invented prices', async () => {
    await createProduct(app, admin.auth, milk.id, {
      name: '2% Milk',
      brand: 'Natrel',
      size: '2 L',
      barcodes: ['036000291452'],
      attributes: { fat: '2%', milk_type: 'partly skimmed' },
      description: 'Fresh partly skimmed milk.',
    });
    const res = await get('/products/natrel-2-percent-milk-2-l').expect(200);
    expect(res.body.data).toMatchObject({
      displayName: 'Natrel 2% Milk',
      description: 'Fresh partly skimmed milk.',
      size: { display: '2 L', net: { value: 2000, unit: 'ml', display: '2 L' } },
      barcodes: [{ code: '036000291452', format: 'UPC-A' }],
      attributes: [
        { key: 'fat', label: 'Fat', value: '2%' },
        { key: 'milk_type', label: 'Milk type', value: 'partly skimmed' },
      ],
      category: { name: 'Dairy & Eggs' },
      subcategory: { name: 'Milk' },
    });
    expect(res.body.data).not.toHaveProperty('price');
    expect(res.body.data).not.toHaveProperty('offers');
  });

  it('answers 404 for hidden products and resolves merged ones to the product kept', async () => {
    const kept = await createProduct(app, admin.auth, dairy, { name: 'Salted Butter', brand: 'Gay Lea', size: '454 g' });
    const duplicate = await createProduct(app, admin.auth, dairy, { name: 'Butter, Salted', brand: 'Gaylea', size: '1 lb' });
    await request(app).post(`/api/v1/admin/products/${duplicate.id}/merge`).set('Authorization', admin.auth).send({ targetId: kept.id }).expect(200);

    const res = await get(`/products/${duplicate.slug}`).expect(200);
    expect(res.body.data).toMatchObject({ id: kept.id, slug: kept.slug });

    const disabled = await createProduct(app, admin.auth, dairy, { enabled: false });
    await get(`/products/${disabled.slug}`).expect(404);
    const archived = await createProduct(app, admin.auth, dairy);
    await request(app).post(`/api/v1/admin/products/${archived.id}/archive`).set('Authorization', admin.auth).expect(200);
    await get(`/products/${archived.slug}`).expect(404);
    await request(app).patch(`/api/v1/admin/categories/${dairy}`).set('Authorization', admin.auth).send({ enabled: false }).expect(200);
    await get(`/products/${kept.slug}`).expect(404);
    await get('/products/no-such-product').expect(404);
  });

  it('never shows products of another country', async () => {
    const usOnly = await createProduct(app, admin.auth, dairy, { name: 'Whole Milk', brand: 'Horizon', size: '64 fl oz', countryCodes: ['US'] });
    await get(`/products/${usOnly.slug}`).expect(404);
    await enableUnitedStatesWithNewYorkCity();
    locationDirectory.invalidate();
    const res = await request(app).get(`/api/v1/products/${usOnly.slug}`).query(NYC_QUERY).expect(200);
    expect(res.body.data.path).toBe(`/us/new-york/new-york-city/products/${usOnly.slug}`);
    expect(res.body.data.size).toMatchObject({ display: '64 fl oz', net: { value: 1892.706, unit: 'ml', display: '1.893 L' } });
  });

  it('validates the location like every location-based endpoint', async () => {
    const res = await request(app).get('/api/v1/products').query({ country: 'ca', region: 'ontario', city: 'atlantis' }).expect(404);
    expect(res.body.error.code).toBe('LOCATION_NOT_FOUND');
    await request(app).get('/api/v1/products').query({ country: 'ca' }).expect(400);
  });
});
