import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination';
import { countrySlugSchema, objectIdSchema, slugSchema } from '../../validators/common';
import {
  archiveStatusSchema,
  booleanQuerySchema,
  optionalTextSchema,
  optionalWebUrlSchema,
} from '../../validators/fields';
import {
  ADMIN_SETTABLE_INTEGRATION_STATUSES,
  INTEGRATION_STATUSES,
  LOGO_PERMISSION_BASES,
} from './retailer.model';

const countryCodeSchema = z
  .string({ error: 'Choose a country' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Choose a country');

const integrationStatusSchema = z.enum(ADMIN_SETTABLE_INTEGRATION_STATUSES, {
  error: '"Approved" and "Integrated" are set automatically once an approved data source is connected',
});

const retailerFields = {
  name: z.string({ error: 'Enter a name' }).trim().min(2, 'Use at least 2 characters').max(120, 'Use at most 120 characters'),
  slug: slugSchema,
  countryCode: countryCodeSchema,
  description: optionalTextSchema(1000),
  websiteUrl: optionalWebUrlSchema,
  officialFlyerUrl: optionalWebUrlSchema,
  integrationStatus: integrationStatusSchema,
  integrationNotes: optionalTextSchema(2000),
  enabled: z.boolean(),
};

export const createRetailerRequestSchema = z.object({
  body: z
    .object({
      ...retailerFields,
      slug: retailerFields.slug.optional(),
      description: retailerFields.description.optional(),
      websiteUrl: retailerFields.websiteUrl.optional(),
      officialFlyerUrl: retailerFields.officialFlyerUrl.optional(),
      integrationStatus: retailerFields.integrationStatus.default('not_started'),
      integrationNotes: retailerFields.integrationNotes.optional(),
      enabled: retailerFields.enabled.default(false),
    })
    .strict(),
});

export const updateRetailerRequestSchema = z.object({
  params: z.object({ retailerId: objectIdSchema }),
  body: z
    .object(retailerFields)
    .partial()
    .strict()
    .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update'),
});

export const retailerIdParamsSchema = z.object({
  params: z.object({ retailerId: objectIdSchema }),
});

export const listAdminRetailersRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    q: z.string().trim().max(100).optional(),
    country: countryCodeSchema.optional(),
    status: archiveStatusSchema,
    enabled: booleanQuerySchema.optional(),
    integrationStatus: z.enum(INTEGRATION_STATUSES).optional(),
    sort: z.enum(['name_asc', 'updated_desc']).default('name_asc'),
  }),
});

/** Multipart text fields sent with a logo upload. */
export const uploadLogoRequestSchema = z.object({
  params: z.object({ retailerId: objectIdSchema }),
  body: z.object({
    permissionBasis: z.enum(LOGO_PERMISSION_BASES, { error: 'Choose why DealsHub may display this logo' }),
    permissionNotes: optionalTextSchema(1000).optional(),
    permissionConfirmed: z.literal('true', {
      error: 'Confirm that DealsHub has permission to display this logo',
    }),
  }),
});

export const getRetailerRequestSchema = z.object({
  params: z.object({ retailerSlug: slugSchema }),
  query: z.object({ country: countrySlugSchema }),
});
