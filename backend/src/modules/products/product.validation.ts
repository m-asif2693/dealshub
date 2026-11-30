import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination';
import { objectIdSchema, slugSchema } from '../../validators/common';
import { booleanQuerySchema, optionalObjectIdSchema, optionalTextSchema } from '../../validators/fields';
import { catalogueImageUploadBodySchema } from '../media/catalogue-image.validation';
import { locationInputSchema } from '../locations/location.validation';
import { SOLD_BY } from './product.model';

export const ATTRIBUTE_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
export const MAX_ATTRIBUTES = 15;
export const MAX_BARCODES = 10;

const countryCodeSchema = z
  .string({ error: 'Choose a country' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Choose a country');

/**
 * Attribute names are normalised ("Fat content" -> "fat_content"); values are trimmed.
 * Errors point at the attribute as typed.
 */
const attributesSchema = z.record(z.string(), z.string()).transform((record, ctx) => {
  const normalized: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(record)) {
    const key = rawKey.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const value = rawValue.trim().replace(/\s+/g, ' ');
    if (!ATTRIBUTE_KEY_PATTERN.test(key)) {
      ctx.addIssue({ code: 'custom', path: [rawKey], message: `"${rawKey}" is not a valid attribute name: start with a letter, then letters, numbers or underscores (max 40)` });
      continue;
    }
    if (value === '' || value.length > 60) {
      ctx.addIssue({ code: 'custom', path: [rawKey], message: `Give "${rawKey}" a value of 1 to 60 characters` });
      continue;
    }
    if (key in normalized) {
      ctx.addIssue({ code: 'custom', path: [rawKey], message: `"${rawKey}" appears twice` });
      continue;
    }
    normalized[key] = value;
  }
  if (Object.keys(normalized).length > MAX_ATTRIBUTES) {
    ctx.addIssue({ code: 'custom', path: [], message: `Record at most ${MAX_ATTRIBUTES} attributes` });
  }
  return normalized;
});

const productFields = {
  name: z.string({ error: 'Enter the product name' }).trim().min(2, 'Use at least 2 characters').max(160, 'Use at most 160 characters'),
  slug: slugSchema,
  brand: optionalTextSchema(80),
  description: optionalTextSchema(2000),
  /** A top-level category or a subcategory (the product is then filed under both). */
  categoryId: objectIdSchema,
  soldBy: z.enum(SOLD_BY, { error: 'Choose how the product is sold' }),
  /** Package size as written on the package, e.g. "2 L" or "6 x 355 mL"; parsed by the API. */
  size: optionalTextSchema(40),
  barcodes: z.array(z.string().max(32, 'This barcode is too long')).max(MAX_BARCODES, `Add at most ${MAX_BARCODES} barcodes`),
  countryCodes: z.array(countryCodeSchema).min(1, 'Choose at least one country').max(5),
  attributes: attributesSchema,
  enabled: z.boolean(),
};

export const createProductRequestSchema = z.object({
  body: z
    .object({
      ...productFields,
      slug: productFields.slug.optional(),
      brand: productFields.brand.optional(),
      description: productFields.description.optional(),
      soldBy: productFields.soldBy.default('package'),
      size: productFields.size.optional(),
      barcodes: productFields.barcodes.default([]),
      attributes: productFields.attributes.default({}),
      enabled: productFields.enabled.default(false),
      /** Similar products the admin confirmed are different (answer to a POSSIBLE_DUPLICATE error). */
      distinctFrom: z.array(objectIdSchema).max(20).default([]),
    })
    .strict(),
});

export const updateProductRequestSchema = z.object({
  params: z.object({ productId: objectIdSchema }),
  body: z
    .object(productFields)
    .partial()
    .strict()
    .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update'),
});

export const productIdParamsSchema = z.object({
  params: z.object({ productId: objectIdSchema }),
});

export const listAdminProductsRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    q: z.string().trim().max(100).optional(),
    categoryId: objectIdSchema.optional(),
    status: z.enum(['active', 'archived', 'merged', 'all']).default('active'),
    enabled: booleanQuerySchema.optional(),
    country: countryCodeSchema.optional(),
    sort: z.enum(['name_asc', 'updated_desc', 'created_desc']).default('updated_desc'),
  }),
});

export const listBrandsRequestSchema = z.object({
  query: z.object({ q: z.string().trim().max(80).optional() }),
});

export const uploadProductImageRequestSchema = z.object({
  params: z.object({ productId: objectIdSchema }),
  body: catalogueImageUploadBodySchema,
});

export const mergeProductRequestSchema = z.object({
  params: z.object({ productId: objectIdSchema }),
  body: z.object({ targetId: objectIdSchema }).strict(),
});

/** A product description to test against the catalogue (e.g. as a retailer lists it). */
export const matchPreviewRequestSchema = z.object({
  body: z
    .object({
      name: z.string({ error: 'Enter the product name as listed' }).trim().min(2, 'Use at least 2 characters').max(200, 'Use at most 200 characters'),
      brand: optionalTextSchema(80).optional(),
      size: optionalTextSchema(40).optional(),
      barcode: optionalTextSchema(32).optional(),
      categoryId: optionalObjectIdSchema.optional(),
    })
    .strict(),
});

export const listPublicProductsRequestSchema = z.object({
  query: locationInputSchema.extend(paginationQuerySchema.shape).extend({
    category: slugSchema.optional(),
    q: z.string().trim().max(100).optional(),
    sort: z.enum(['name_asc', 'newest']).default('name_asc'),
  }),
});

export const getPublicProductRequestSchema = z.object({
  params: z.object({ productSlug: slugSchema }),
  query: locationInputSchema,
});
