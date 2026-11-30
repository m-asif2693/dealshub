import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination';
import { isValidIsoDate } from '../../utils/zoned-time';
import { objectIdSchema, slugSchema } from '../../validators/common';
import { optionalObjectIdSchema, optionalTextSchema, optionalWebUrlSchema } from '../../validators/fields';
import { locationInputSchema } from '../locations/location.validation';
import { DEAL_SCOPES } from '../deals/deal-rules';
import { FLYER_ACTIONS, FLYER_STATUSES, FLYER_TIMINGS } from './flyer-rules';

const webUrlSchema = z
  .url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'Enter a full web address starting with https://' })
  .max(2048, 'This web address is too long')
  .transform((value) => new URL(value).toString());

const calendarDateSchema = z
  .string({ error: 'Enter the date printed on the flyer' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD')
  .refine(isValidIsoDate, 'Enter a real date');

export const flyerSlugSchema = z
  .string()
  .trim()
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Must be a valid slug');

const flyerFields = {
  retailerId: objectIdSchema,
  scope: z.enum(DEAL_SCOPES, { error: 'Choose where the flyer applies' }),
  storeId: optionalObjectIdSchema,
  cityId: optionalObjectIdSchema,
  regionId: optionalObjectIdSchema,
  title: z.string({ error: 'Enter the flyer title' }).trim().min(3, 'Enter the flyer title').max(120, 'Use at most 120 characters'),
  flyerUrl: webUrlSchema,
  documentUrl: optionalWebUrlSchema,
  startDate: calendarDateSchema,
  expiryDate: calendarDateSchema,
  sourceId: optionalObjectIdSchema,
  notes: optionalTextSchema(1000),
};

export const createFlyerRequestSchema = z.object({
  body: z
    .object({
      ...flyerFields,
      storeId: flyerFields.storeId.optional(),
      cityId: flyerFields.cityId.optional(),
      regionId: flyerFields.regionId.optional(),
      documentUrl: flyerFields.documentUrl.optional(),
      sourceId: flyerFields.sourceId.optional(),
      notes: flyerFields.notes.optional(),
    })
    .strict(),
});

/** The retailer of a flyer never changes (its offers point to it). */
export const updateFlyerRequestSchema = z.object({
  params: z.object({ flyerId: objectIdSchema }),
  body: z
    .object({ ...flyerFields })
    .omit({ retailerId: true })
    .partial()
    .strict()
    .refine((body) => Object.keys(body).length > 0, { message: 'Provide at least one field to update' }),
});

export const flyerIdParamsSchema = z.object({ params: z.object({ flyerId: objectIdSchema }) });

export const flyerPageParamsSchema = z.object({ params: z.object({ flyerId: objectIdSchema, pageId: objectIdSchema }) });

export const reorderFlyerPagesRequestSchema = z.object({
  params: z.object({ flyerId: objectIdSchema }),
  body: z.object({ pageIds: z.array(objectIdSchema).min(1).max(200) }).strict(),
});

export const flyerActionRequestSchema = z.object({
  params: z.object({ flyerId: objectIdSchema }),
  body: z.object({ action: z.enum(FLYER_ACTIONS, { error: 'Unknown action' }), note: optionalTextSchema(500).optional() }).strict(),
});

export const listAdminFlyersRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    status: z.enum([...FLYER_STATUSES, 'all']).default('all'),
    timing: z.enum(FLYER_TIMINGS).optional(),
    retailerId: objectIdSchema.optional(),
    sourceId: objectIdSchema.optional(),
    q: z.string().trim().max(100).optional(),
  }),
});

const publicFilters = {
  retailer: slugSchema.optional(),
  store: slugSchema.optional(),
  /** ISO week, e.g. 2026-W48: flyers valid at some point that week (in the city's time zone). */
  week: z
    .string()
    .trim()
    .regex(/^\d{4}-W\d{2}$/, 'Use the week format 2026-W48')
    .optional(),
};

export const listPublicFlyersRequestSchema = z.object({
  query: locationInputSchema.extend(paginationQuerySchema.shape).extend({
    ...publicFilters,
    /** current and upcoming by default; expired only where the source permits historical access. */
    timing: z.enum(FLYER_TIMINGS).optional(),
  }),
});

export const flyerFacetsRequestSchema = z.object({ query: locationInputSchema });

export const publicFlyerRequestSchema = z.object({
  params: z.object({ flyerSlug: flyerSlugSchema }),
  query: locationInputSchema,
});
