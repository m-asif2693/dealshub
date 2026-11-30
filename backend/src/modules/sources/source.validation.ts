import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination';
import { isValidTimeZone } from '../../utils/timezone';
import { isValidIsoDate } from '../../utils/zoned-time';
import { objectIdSchema } from '../../validators/common';
import { booleanQuerySchema, optionalTextSchema } from '../../validators/fields';
import { ADAPTER_KEYS, COLLECTION_METHODS, cronProblem, MAX_REQUESTS_PER_MINUTE, PERMISSION_STATUSES } from './source-rules';

function emptyToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

/** http(s) only; the service also requires https in production. */
const endpointUrlSchema = z.preprocess(
  emptyToNull,
  z
    .url({ protocol: /^https?$/, error: 'Enter the full address of the feed or API, starting with https://' })
    .max(2048, 'This address is too long')
    .nullable(),
);

const termsUrlSchema = z.preprocess(
  emptyToNull,
  z.url({ protocol: /^https?$/, error: 'Enter a full web address starting with https://' }).max(2048).nullable(),
);

const calendarDateSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD')
    .refine(isValidIsoDate, 'Enter a real date')
    .nullable(),
);

const scheduleSchema = z.preprocess(
  (value) => (value && typeof value === 'object' && 'cron' in value && emptyToNull((value as { cron: unknown }).cron) === null ? null : value),
  z
    .object({
      cron: z.string().trim().min(1).max(100),
      timezone: z.string().trim().refine(isValidTimeZone, 'Choose a valid time zone'),
    })
    .superRefine((schedule, ctx) => {
      const problem = cronProblem(schedule.cron);
      if (problem) ctx.addIssue({ code: 'custom', path: ['cron'], message: problem });
    })
    .nullable(),
);

const sourceFields = {
  name: z.string({ error: 'Enter a name' }).trim().min(2, 'Enter a name').max(120),
  collectionMethod: z.enum(COLLECTION_METHODS, { error: 'Choose how the data is obtained' }),
  adapterKey: z.preprocess(emptyToNull, z.enum(ADAPTER_KEYS, { error: 'Choose an existing collector' }).nullable()),
  endpointUrl: endpointUrlSchema,
  requestsPerMinute: z.coerce.number().int().min(1).max(MAX_REQUESTS_PER_MINUTE, `At most ${MAX_REQUESTS_PER_MINUTE} requests per minute`),
  schedule: scheduleSchema,
  staleAfterHours: z.coerce.number().int().min(1).max(24 * 30),
  publishWithoutReview: z.boolean(),
  notes: optionalTextSchema(1000),
};

export const createSourceRequestSchema = z.object({
  body: z
    .object({
      ...sourceFields,
      retailerId: objectIdSchema,
      adapterKey: sourceFields.adapterKey.optional(),
      endpointUrl: sourceFields.endpointUrl.optional(),
      requestsPerMinute: sourceFields.requestsPerMinute.optional(),
      schedule: sourceFields.schedule.optional(),
      staleAfterHours: sourceFields.staleAfterHours.optional(),
      publishWithoutReview: sourceFields.publishWithoutReview.optional(),
      notes: sourceFields.notes.optional(),
    })
    .strict(),
});

export const updateSourceRequestSchema = z.object({
  params: z.object({ sourceId: objectIdSchema }),
  body: z
    .object(sourceFields)
    .partial()
    .strict()
    .refine((body) => Object.keys(body).length > 0, { message: 'Provide at least one field to update' }),
});

export const sourceIdParamsSchema = z.object({ params: z.object({ sourceId: objectIdSchema }) });

export const permissionDecisionRequestSchema = z.object({
  params: z.object({ sourceId: objectIdSchema }),
  body: z
    .object({
      status: z.enum(PERMISSION_STATUSES.filter((status) => status !== 'pending') as ['approved', 'denied', 'revoked'], {
        error: 'Choose approve, deny or revoke',
      }),
      automatedCollectionAllowed: z.boolean().default(false),
      redistributionAllowed: z.boolean().default(false),
      historicalAccessAllowed: z.boolean().default(false),
      termsUrl: termsUrlSchema.optional(),
      termsReviewedAt: calendarDateSchema.optional(),
      robotsTxtReviewedAt: calendarDateSchema.optional(),
      accessRestrictions: z.boolean().default(false),
      evidence: optionalTextSchema(2000).optional(),
      notes: optionalTextSchema(1000).optional(),
    })
    .strict(),
});

export const listSourcesRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    q: z.string().trim().max(100).optional(),
    retailerId: objectIdSchema.optional(),
    enabled: booleanQuerySchema.optional(),
    permissionStatus: z.enum(PERMISSION_STATUSES).optional(),
  }),
});
