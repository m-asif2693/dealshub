import type { Express } from 'express';
import sharp from 'sharp';
import request from 'supertest';
import { CategoryModel } from '../../src/modules/categories/category.model';

/** Id of a seeded category (seedCategories() must have run). */
export async function categoryIdBySlug(slug: string): Promise<string> {
  const category = await CategoryModel.findOne({ slug }).lean();
  if (!category) throw new Error(`Category "${slug}" not found; seed the categories first`);
  return category._id.toString();
}

let counter = 0;

export function categoryPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1;
  return { name: `Test Category ${counter}`, icon: 'shopping-basket', ...overrides };
}

export async function createCategory(app: Express, auth: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/v1/admin/categories').set('Authorization', auth).send(categoryPayload(overrides));
  if (res.status !== 201) throw new Error(`Creating a category failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; slug: string; name: string };
}

/**
 * A product payload. Each default product gets its own brand so that test products never look
 * like duplicates of each other unless a test wants them to.
 */
export function productPayload(categoryId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  counter += 1;
  return {
    name: `Sample Product ${counter}`,
    brand: `Brand ${counter}`,
    categoryId,
    soldBy: 'package',
    size: '500 g',
    countryCodes: ['CA'],
    enabled: true,
    ...overrides,
  };
}

export async function createProduct(app: Express, auth: string, categoryId: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/v1/admin/products').set('Authorization', auth).send(productPayload(categoryId, overrides));
  if (res.status !== 201) throw new Error(`Creating a product failed (${res.status}): ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; slug: string; name: string; displayName: string };
}

/** A small real PNG (signature-checked and decoded by the API). */
export function testPng(width = 400, height = 300): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 30, g: 140, b: 90 } } })
    .png()
    .toBuffer();
}

export const TORONTO_QUERY = { country: 'ca', region: 'ontario', city: 'toronto' };
