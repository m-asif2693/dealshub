import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination';
import { objectIdSchema, slugSchema } from '../../validators/common';
import { optionalObjectIdSchema, optionalTextSchema, optionalWebUrlSchema } from '../../validators/fields';
import { locationInputSchema } from '../locations/location.validation';
import { DEAL_ACTIONS, DEAL_SCOPES, DEAL_STATUSES, PRICE_UNITS, PROMOTION_TYPES } from './deal-rules';

function emptyToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

const priceSchema = z.string({ error: 'Enter the price' }).trim().regex(/^\d+(\.\d+)?$/, 'Enter a price like 3.99');
const optionalPriceSchema = z.preprocess(emptyToNull, priceSchema.nullable());
const optionalDateSchema = z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD').nullable());
const optionalQuantitySchema = z.preprocess(
  emptyToNull,
  z.coerce.number({ error: 'Enter a whole number' }).int('Enter a whole number').nullable(),
);

const dealFields = {
  productId: objectIdSchema,
  retailerId: objectIdSchema,
  scope: z.enum(DEAL_SCOPES, { error: 'Choose where the price applies' }),
  storeId: optionalObjectIdSchema,
  cityId: optionalObjectIdSchema,
  regionId: optionalObjectIdSchema,
  promotionType: z.enum(PROMOTION_TYPES, { error: 'Choose the type of offer' }),
  priceUnit: z.enum(PRICE_UNITS, { error: 'Choose what the price is for' }),
  regularPrice: optionalPriceSchema,
  salePrice: priceSchema,
  multiBuyQuantity: optionalQuantitySchema,
  title: optionalTextSchema(120),
  description: optionalTextSchema(1000),
  conditions: optionalTextSchema(200),
  startDate: optionalDateSchema,
  expiryDate: optionalDateSchema,
  sourceUrl: optionalWebUrlSchema,
  sourceNote: optionalTextSchema(500),
  flyerId: optionalObjectIdSchema,
  flyerPage: z.preprocess(emptyToNull, z.coerce.number({ error: 'Enter a page number' }).int('Enter a page number').min(1, 'Pages start at 1').max(500).nullable()),
};

/** Options of a save: publish at once (reviewers only) and confirm an unusually large discount. */
const saveOptions = {
  publish: z.boolean().default(false),
  confirmLargeDiscount: z.boolean().default(false),
};

export const createDealRequestSchema = z.object({
  body: z
    .object({
      ...dealFields,
      storeId: dealFields.storeId.optional(),
      cityId: dealFields.cityId.optional(),
      regionId: dealFields.regionId.optional(),
      promotionType: dealFields.promotionType.default('sale'),
      priceUnit: dealFields.priceUnit.optional(),
      regularPrice: dealFields.regularPrice.optional(),
      multiBuyQuantity: dealFields.multiBuyQuantity.optional(),
      title: dealFields.title.optional(),
      description: dealFields.description.optional(),
      conditions: dealFields.conditions.optional(),
      startDate: dealFields.startDate.optional(),
      expiryDate: dealFields.expiryDate.optional(),
      sourceUrl: dealFields.sourceUrl.optional(),
      sourceNote: dealFields.sourceNote.optional(),
      flyerId: dealFields.flyerId.optional(),
      flyerPage: dealFields.flyerPage.optional(),
      ...saveOptions,
    })
    .strict(),
});

export const updateDealRequestSchema = z.object({
  params: z.object({ dealId: objectIdSchema }),
  body: z
    .object({ ...dealFields, productId: dealFields.productId, ...saveOptions })
    .partial()
    .strict()
    .refine((body) => Object.keys(body).some((key) => !['publish', 'confirmLargeDiscount'].includes(key)) || body.publish === true, {
      message: 'Provide at least one field to update',
    }),
});

export const dealIdParamsSchema = z.object({ params: z.object({ dealId: objectIdSchema }) });

export const dealActionRequestSchema = z.object({
  params: z.object({ dealId: objectIdSchema }),
  body: z.object({ action: z.enum(DEAL_ACTIONS, { error: 'Unknown action' }), note: optionalTextSchema(500).optional() }).strict(),
});

export const listAdminDealsRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    status: z.enum([...DEAL_STATUSES, 'all']).default('pending_review'),
    retailerId: objectIdSchema.optional(),
    cityId: objectIdSchema.optional(),
    productId: objectIdSchema.optional(),
    flyerId: objectIdSchema.optional(),
    q: z.string().trim().max(100).optional(),
  }),
});

export const DEAL_SORTS = ['price_asc', 'discount_desc', 'newest', 'expiring_soon', 'name_asc'] as const;

export const listPublicDealsRequestSchema = z.object({
  query: locationInputSchema.extend(paginationQuerySchema.shape).extend({
    category: slugSchema.optional(),
    retailer: slugSchema.optional(),
    store: slugSchema.optional(),
    brand: z.string().trim().max(80).optional(),
    minDiscount: z.coerce.number().int().min(1).max(99).optional(),
    maxPrice: priceSchema.optional(),
    expiresWithin: z.enum(['1', '3', '7']).optional(),
    dealType: z.enum(PROMOTION_TYPES).optional(),
    timing: z.enum(['current', 'upcoming']).default('current'),
    q: z.string().trim().max(100).optional(),
    /** Offers taken from one flyer (its slug). */
    flyer: z.string().trim().max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Must be a valid slug').optional(),
    sort: z.enum(DEAL_SORTS).default('discount_desc'),
  }),
});

export const DEAL_COLLECTIONS = ['featured', 'recent', 'top-discounts', 'expiring-soon'] as const;
export type DealCollection = (typeof DEAL_COLLECTIONS)[number];

export const dealCollectionRequestSchema = z.object({
  params: z.object({ name: z.enum(DEAL_COLLECTIONS) }),
  query: locationInputSchema,
});

export const dealFacetsRequestSchema = z.object({ query: locationInputSchema });

export const productOffersRequestSchema = z.object({
  params: z.object({ productSlug: slugSchema }),
  query: locationInputSchema.extend({ days: z.coerce.number().int().min(7).max(730).default(365) }),
});
