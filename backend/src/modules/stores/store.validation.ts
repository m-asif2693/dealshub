import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination';
import { objectIdSchema, slugSchema } from '../../validators/common';
import {
  archiveStatusSchema,
  booleanQuerySchema,
  optionalTextSchema,
  optionalWebUrlSchema,
} from '../../validators/fields';
import { locationInputSchema } from '../locations/location.validation';
import { CLOSES_PATTERN, DAYS_OF_WEEK, findOpeningHoursProblems, OPENS_PATTERN } from './opening-hours';

const coordinatesSchema = z
  .object({
    latitude: z.number({ error: 'Enter the latitude' }).min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90'),
    longitude: z
      .number({ error: 'Enter the longitude' })
      .min(-180, 'Longitude must be between -180 and 180')
      .max(180, 'Longitude must be between -180 and 180'),
  })
  .strict();

const periodSchema = z
  .object({
    day: z.enum(DAYS_OF_WEEK),
    opens: z.string().regex(OPENS_PATTERN, 'Use 24-hour time, e.g. 08:00'),
    closes: z.string().regex(CLOSES_PATTERN, 'Use 24-hour time, e.g. 22:00 (24:00 for midnight)'),
  })
  .strict();

const hoursSchema = z
  .object({
    periods: z.array(periodSchema).max(21, 'Too many opening periods'),
    /** The admin confirms these hours were checked with the store or the retailer's website. */
    verified: z.boolean(),
  })
  .strict()
  .superRefine((hours, ctx) => {
    if (hours.verified && hours.periods.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['periods'], message: 'Add the opening hours before marking them as verified' });
    }
    for (const problem of findOpeningHoursProblems(hours.periods)) {
      ctx.addIssue({ code: 'custom', path: ['periods'], message: problem });
    }
  });

const addressSchema = z
  .object({
    line1: z.string({ error: 'Enter the street address' }).trim().min(3, 'Enter the street address').max(200, 'Use at most 200 characters'),
    line2: optionalTextSchema(200).optional(),
    postalCode: z.string({ error: 'Enter the postal code' }).trim().min(3, 'Enter the postal code').max(12, 'This postal code is too long'),
  })
  .strict();

const storeFields = {
  retailerId: objectIdSchema,
  cityId: objectIdSchema,
  name: z.string({ error: 'Enter the store name' }).trim().min(2, 'Use at least 2 characters').max(150, 'Use at most 150 characters'),
  slug: slugSchema,
  address: addressSchema,
  coordinates: coordinatesSchema.nullable(),
  /** IANA time zone; null means "use the city's". */
  timezone: z.string().trim().min(1).max(64).nullable(),
  hours: hoursSchema.nullable(),
  phone: optionalTextSchema(30),
  websiteUrl: optionalWebUrlSchema,
  externalStoreId: optionalTextSchema(64),
  enabled: z.boolean(),
};

export const createStoreRequestSchema = z.object({
  body: z
    .object({
      retailerId: storeFields.retailerId,
      cityId: storeFields.cityId,
      name: storeFields.name,
      address: storeFields.address,
      slug: storeFields.slug.optional(),
      coordinates: storeFields.coordinates.optional(),
      timezone: storeFields.timezone.optional(),
      hours: storeFields.hours.optional(),
      phone: storeFields.phone.optional(),
      websiteUrl: storeFields.websiteUrl.optional(),
      externalStoreId: storeFields.externalStoreId.optional(),
      enabled: storeFields.enabled.default(false),
    })
    .strict(),
});

export const updateStoreRequestSchema = z.object({
  params: z.object({ storeId: objectIdSchema }),
  body: z
    .object(storeFields)
    .partial()
    .strict()
    .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update'),
});

export const storeIdParamsSchema = z.object({
  params: z.object({ storeId: objectIdSchema }),
});

export const listAdminStoresRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    q: z.string().trim().max(100).optional(),
    retailerId: objectIdSchema.optional(),
    cityId: objectIdSchema.optional(),
    status: archiveStatusSchema,
    enabled: booleanQuerySchema.optional(),
  }),
});

export const listStoresRequestSchema = z.object({
  query: locationInputSchema.extend({ retailer: slugSchema.optional() }).extend(paginationQuerySchema.shape),
});

export const getStoreRequestSchema = z.object({
  params: z.object({ storeSlug: slugSchema }),
  query: locationInputSchema,
});
