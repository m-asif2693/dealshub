import type { Express } from 'express';
import request from 'supertest';
import { addDaysToIsoDate, zonedIsoDate } from '../../src/utils/zoned-time';
import { categoryIdBySlug, createProduct } from './catalogue';
import { createRetailer, createStore, torontoCityId } from './retail';

export const TORONTO = { country: 'ca', region: 'ontario', city: 'toronto' };

/** Today's date in Toronto, plus n days ("2026-11-25"). */
export function torontoDate(days = 0): string {
  return addDaysToIsoDate(zonedIsoDate(new Date(), 'America/Toronto'), days);
}

export interface DealWorld {
  torontoId: string;
  dairy: string;
  retailer: { id: string; slug: string; name: string };
  store: { id: string; slug: string; name: string };
  product: { id: string; slug: string; displayName: string };
}

let counter = 0;

/** An enabled Toronto retailer with one store, and an enabled 2 L product (categories seeded). */
export async function dealWorld(app: Express, auth: string): Promise<DealWorld> {
  counter += 1;
  const torontoId = await torontoCityId();
  const dairy = await categoryIdBySlug('dairy-and-eggs');
  const retailer = await createRetailer(app, auth, { name: `Deal Grocer ${counter}`, enabled: true });
  const store = await createStore(app, auth, retailer.id, torontoId, { name: `Deal Grocer ${counter} Queen West` });
  const product = await createProduct(app, auth, dairy, { name: '2% Milk', brand: `Dairy Farm ${counter}`, size: '2 L' });
  return { torontoId, dairy, retailer, store, product };
}

export function dealPayload(world: DealWorld, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    productId: world.product.id,
    retailerId: world.retailer.id,
    scope: 'store',
    storeId: world.store.id,
    promotionType: 'sale',
    regularPrice: '5.49',
    salePrice: '3.99',
    startDate: torontoDate(0),
    expiryDate: torontoDate(6),
    sourceUrl: 'https://www.example.com/flyer/week-48',
    ...overrides,
  };
}

export async function createDeal(app: Express, auth: string, world: DealWorld, overrides: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/v1/admin/deals').set('Authorization', auth).send(dealPayload(world, overrides));
  if (res.status !== 201) throw new Error(`Creating a deal failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; status: string };
}
