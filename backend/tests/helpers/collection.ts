import type { Express } from 'express';
import request from 'supertest';
import { categoryIdBySlug, createProduct } from './catalogue';
import { torontoDate } from './deals';
import { createRetailer, createStore, torontoCityId } from './retail';

export const COLLECTOR_AUTH = `Bearer ${process.env.COLLECTOR_API_TOKEN}`;
export const FEED_URL = 'https://feeds.example.com/offers.json';

/** A valid EAN-13 from 12 digits (check digit computed). */
export function ean13(twelve: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(twelve[11 - i]) * (i % 2 === 0 ? 3 : 1);
  return `${twelve}${(10 - (sum % 10)) % 10}`;
}

let counter = 0;

export interface CollectionWorld {
  torontoId: string;
  dairy: string;
  retailer: { id: string; slug: string; name: string };
  store: { id: string; slug: string; name: string; externalStoreId: string };
  /** A catalogue product with a barcode. */
  milk: { id: string; slug: string; displayName: string; barcode: string };
}

/** A Toronto retailer with a store that has the retailer's own store id, and a product with a barcode. */
export async function collectionWorld(app: Express, auth: string): Promise<CollectionWorld> {
  counter += 1;
  const torontoId = await torontoCityId();
  const dairy = await categoryIdBySlug('dairy-and-eggs');
  const retailer = await createRetailer(app, auth, { name: `Feed Grocer ${counter}`, enabled: true });
  const externalStoreId = `TOR-${counter}`;
  const created = await createStore(app, auth, retailer.id, torontoId, { name: `Feed Grocer ${counter} Annex`, externalStoreId });
  const store = { ...created, externalStoreId };
  const barcode = ean13(`0628915${String(counter).padStart(5, '0')}`);
  const milk = await createProduct(app, auth, dairy, { name: '2% Milk', brand: `Farm ${counter}`, size: '2 L', barcodes: [barcode] });
  return { torontoId, dairy, retailer, store, milk: { ...milk, barcode } };
}

/** An authorised feed source, approved by a super admin and enabled. */
export async function approvedSource(app: Express, superAdminAuth: string, retailerId: string, overrides: Record<string, unknown> = {}) {
  const created = await request(app)
    .post('/api/v1/admin/sources')
    .set('Authorization', superAdminAuth)
    .send({ name: 'Weekly offers feed', retailerId, collectionMethod: 'authorized_feed', adapterKey: 'dealshub_feed_v1', endpointUrl: FEED_URL, ...overrides });
  if (created.status !== 201) throw new Error(`Creating a source failed (${created.status}): ${JSON.stringify(created.body)}`);
  const id = created.body.data.id as string;
  const decided = await request(app)
    .post(`/api/v1/admin/sources/${id}/permission`)
    .set('Authorization', superAdminAuth)
    .send({
      status: 'approved',
      automatedCollectionAllowed: true,
      redistributionAllowed: true,
      termsUrl: 'https://www.example.com/data-agreement',
      termsReviewedAt: torontoDate(-1),
      evidence: 'Signed data agreement of Nov 2026 allows collection and publication.',
    });
  if (decided.status !== 200) throw new Error(`Approving failed (${decided.status}): ${JSON.stringify(decided.body)}`);
  const enabled = await request(app).post(`/api/v1/admin/sources/${id}/enable`).set('Authorization', superAdminAuth);
  if (enabled.status !== 200) throw new Error(`Enabling failed (${enabled.status}): ${JSON.stringify(enabled.body)}`);
  return enabled.body.data as { id: string; name: string; slug: string };
}

/** Staff start a collection and a collector claims it. */
export async function claimedRun(app: Express, auth: string, sourceId: string): Promise<string> {
  const queued = await request(app).post(`/api/v1/admin/sources/${sourceId}/runs`).set('Authorization', auth);
  if (queued.status !== 201) throw new Error(`Queueing failed (${queued.status}): ${JSON.stringify(queued.body)}`);
  const claim = await request(app).post('/api/v1/scraping/runs/claim').set('Authorization', COLLECTOR_AUTH).send({ collectorId: 'test-collector', adapters: ['dealshub_feed_v1'] });
  if (claim.status !== 200) throw new Error(`Claiming failed (${claim.status}): ${JSON.stringify(claim.body)}`);
  return claim.body.data.run.id as string;
}

export function offer(world: CollectionWorld, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1;
  return {
    externalId: `offer-${counter}`,
    product: { name: `${world.milk.displayName}`, brand: null, size: '2 L', barcode: world.milk.barcode },
    scope: 'store',
    externalStoreId: world.store.externalStoreId,
    promotionType: 'sale',
    regularPrice: '5.49',
    salePrice: '3.99',
    currencyCode: 'CAD',
    startDate: torontoDate(0),
    expiryDate: torontoDate(6),
    url: 'https://feeds.example.com/offers/1',
    observedAt: new Date().toISOString(),
    ...overrides,
  };
}

let batch = 0;
export function sendRecords(app: Express, runId: string, records: unknown[], key = `batch-${Date.now()}-${(batch += 1)}`) {
  return request(app).post(`/api/v1/scraping/runs/${runId}/records`).set('Authorization', COLLECTOR_AUTH).set('Idempotency-Key', key).send({ records });
}

export function completeRun(app: Express, runId: string, body: Record<string, unknown> = { outcome: 'succeeded', fetched: 1 }) {
  return request(app).post(`/api/v1/scraping/runs/${runId}/complete`).set('Authorization', COLLECTOR_AUTH).send(body);
}
