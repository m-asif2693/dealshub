import type { Express } from 'express';
import request from 'supertest';
import { CityModel } from '../../src/modules/cities/city.model';

/** Toronto's id (the reference seed must have run). */
export async function torontoCityId(): Promise<string> {
  const toronto = await CityModel.findOne({ code: 'CA-ON-TORONTO' }).lean();
  if (!toronto) throw new Error('Seed the reference data first');
  return toronto._id.toString();
}

let counter = 0;

export function retailerPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1;
  return {
    name: `Test Grocer ${counter}`,
    countryCode: 'CA',
    websiteUrl: 'https://www.example.com',
    enabled: true,
    ...overrides,
  };
}

export async function createRetailer(app: Express, auth: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/v1/admin/retailers').set('Authorization', auth).send(retailerPayload(overrides));
  if (res.status !== 201) throw new Error(`Creating a retailer failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; slug: string; name: string };
}

export const VERIFIED_WEEKDAY_HOURS = {
  periods: [
    { day: 'monday', opens: '08:00', closes: '22:00' },
    { day: 'tuesday', opens: '08:00', closes: '22:00' },
    { day: 'sunday', opens: '09:00', closes: '18:00' },
  ],
  verified: true,
};

export function storePayload(retailerId: string, cityId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1;
  return {
    retailerId,
    cityId,
    name: `Test Store ${counter}`,
    address: { line1: `${counter} Example St`, postalCode: 'm5v 2t6' },
    coordinates: { latitude: 43.6426, longitude: -79.3871 },
    phone: '416-555-0123',
    enabled: true,
    ...overrides,
  };
}

export async function createStore(app: Express, auth: string, retailerId: string, cityId: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/v1/admin/stores').set('Authorization', auth).send(storePayload(retailerId, cityId, overrides));
  if (res.status !== 201) throw new Error(`Creating a store failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; slug: string; name: string };
}
