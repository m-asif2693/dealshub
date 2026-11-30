import type { Express } from 'express';
import request from 'supertest';
import { type DealWorld, torontoDate } from './deals';

let counter = 0;

/**
 * A source for a retailer's flyers (copied by staff) whose permission a super admin decided.
 * Flyer pages may be shown only with `redistributionAllowed`.
 */
export async function flyerSource(
  app: Express,
  superAdminAuth: string,
  retailerId: string,
  options: { redistributionAllowed?: boolean; historicalAccessAllowed?: boolean; status?: 'approved' | 'denied' } = {},
): Promise<{ id: string; name: string }> {
  counter += 1;
  const created = await request(app)
    .post('/api/v1/admin/sources')
    .set('Authorization', superAdminAuth)
    .send({ name: `Flyers provided by the retailer ${counter}`, retailerId, collectionMethod: 'manual' });
  if (created.status !== 201) throw new Error(`Creating a source failed (${created.status}): ${JSON.stringify(created.body)}`);
  const id = created.body.data.id as string;
  const status = options.status ?? 'approved';
  const decided = await request(app)
    .post(`/api/v1/admin/sources/${id}/permission`)
    .set('Authorization', superAdminAuth)
    .send(
      status === 'approved'
        ? {
            status,
            automatedCollectionAllowed: false,
            redistributionAllowed: options.redistributionAllowed ?? true,
            historicalAccessAllowed: options.historicalAccessAllowed ?? false,
            termsReviewedAt: torontoDate(-1),
            evidence: 'Marketing agreement of Nov 2026: flyer images may be shown on DealsHub.',
          }
        : { status, notes: 'No agreement' },
    );
  if (decided.status !== 200) throw new Error(`Deciding failed (${decided.status}): ${JSON.stringify(decided.body)}`);
  return { id, name: created.body.data.name as string };
}

export function flyerPayload(world: Pick<DealWorld, 'retailer' | 'torontoId'>, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1;
  return {
    retailerId: world.retailer.id,
    scope: 'city',
    cityId: world.torontoId,
    title: `Weekly flyer ${counter}`,
    flyerUrl: 'https://www.example.com/flyer/this-week',
    startDate: torontoDate(-1),
    expiryDate: torontoDate(5),
    ...overrides,
  };
}

export async function createFlyer(app: Express, auth: string, world: Pick<DealWorld, 'retailer' | 'torontoId'>, overrides: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/v1/admin/flyers').set('Authorization', auth).send(flyerPayload(world, overrides));
  if (res.status !== 201) throw new Error(`Creating a flyer failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; slug: string; title: string; status: string };
}

export async function publishFlyer(app: Express, auth: string, flyerId: string) {
  const res = await request(app).post(`/api/v1/admin/flyers/${flyerId}/actions`).set('Authorization', auth).send({ action: 'publish' });
  if (res.status !== 200) throw new Error(`Publishing failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.data;
}
