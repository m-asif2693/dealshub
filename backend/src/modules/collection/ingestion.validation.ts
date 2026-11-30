import { z } from 'zod';
import { objectIdSchema } from '../../validators/common';
import { DEAL_SCOPES, PRICE_UNITS, PROMOTION_TYPES } from '../deals/deal-rules';

/**
 * The offer format collectors send (`POST /scraping/runs/:runId/records`). Collectors validate it
 * too (scrapers/models), but the API never trusts them: every record is checked again here and
 * then against the deal rules of Phase 4.
 */

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.string().trim().max(max).nullish());
const priceSchema = z.string({ error: 'Send prices as decimal strings like "3.99"' }).trim().regex(/^\d{1,6}(\.\d{1,4})?$/, 'Send prices as decimal strings like "3.99"');
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD')
  .nullish();

export const collectedRecordSchema = z
  .object({
    kind: z.literal('offer').optional(),
    /** The offer's id at the source (stable across runs). */
    externalId: text(200),
    product: z
      .object({
        externalProductId: optionalText(200),
        name: z.string().trim().min(2).max(300),
        brand: optionalText(120),
        size: optionalText(60),
        barcode: optionalText(20),
      })
      .strict(),
    scope: z.enum(DEAL_SCOPES),
    /** The retailer's own store id (scope "store"); stores carry it in the admin. */
    externalStoreId: optionalText(64),
    /** e.g. "CA-ON-TORONTO" (scope "city"). */
    cityCode: optionalText(40),
    /** ISO 3166-2, e.g. "CA-ON" (scope "region"). */
    regionCode: optionalText(10),
    promotionType: z.enum(PROMOTION_TYPES).default('sale'),
    priceUnit: z.enum(PRICE_UNITS).nullish(),
    regularPrice: priceSchema.nullish(),
    salePrice: priceSchema,
    multiBuyQuantity: z.number().int().min(2).max(99).nullish(),
    currencyCode: z.enum(['CAD', 'USD']),
    title: optionalText(120),
    description: optionalText(1000),
    conditions: optionalText(200),
    startDate: calendarDate,
    expiryDate: calendarDate,
    /** Where the offer is published at the source. */
    url: z.url({ protocol: /^https?$/ }).max(2048),
    /** The id (at the source) of the flyer the offer is printed in; the flyer is sent before its offers. */
    flyerId: optionalText(200),
    flyerPage: z.number().int().min(1).max(500).nullish(),
    /** When the collector read it. */
    observedAt: z.iso.datetime({ offset: true }),
  })
  .strict();

export type CollectedRecord = z.output<typeof collectedRecordSchema>;

/**
 * A weekly flyer (`kind: "flyer"`, spec 11): its details and the link to the original. Page images
 * are never sent by collectors; staff add them where the source's permission allows it.
 */
export const collectedFlyerSchema = z
  .object({
    kind: z.literal('flyer'),
    externalId: text(200),
    title: z.string().trim().min(3).max(120),
    /** The original flyer at the retailer. */
    url: z.url({ protocol: /^https?$/ }).max(2048),
    /** An authorised document (e.g. the retailer's PDF). */
    documentUrl: z.url({ protocol: /^https?$/ }).max(2048).nullish(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD'),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the date format YYYY-MM-DD'),
    scope: z.enum(DEAL_SCOPES),
    externalStoreId: optionalText(64),
    cityCode: optionalText(40),
    regionCode: optionalText(10),
    observedAt: z.iso.datetime({ offset: true }),
  })
  .strict();

export type CollectedFlyer = z.output<typeof collectedFlyerSchema>;

export const MAX_RECORDS_PER_BATCH = 200;

export const claimRequestSchema = z.object({
  body: z
    .object({
      collectorId: z.string().trim().min(1).max(120),
      adapters: z.array(z.string().trim().min(1).max(64)).min(1).max(50),
    })
    .strict(),
});

export const runIdParamsSchema = z.object({ params: z.object({ runId: objectIdSchema }) });

export const ingestRequestSchema = z.object({
  params: z.object({ runId: objectIdSchema }),
  body: z.object({ records: z.array(z.unknown()).min(1).max(MAX_RECORDS_PER_BATCH) }).strict(),
});

/** The `Idempotency-Key` header: a batch resent with the same key gets the first answer. */
export const idempotencyKeySchema = z
  .string({ error: 'Send an Idempotency-Key header with each batch' })
  .trim()
  .regex(/^[A-Za-z0-9._:-]{8,200}$/, 'The Idempotency-Key header must be 8 to 200 letters, digits, ".", "_", ":" or "-"');

export const completeRequestSchema = z.object({
  params: z.object({ runId: objectIdSchema }),
  body: z
    .object({
      outcome: z.enum(['succeeded', 'failed']),
      fetched: z.number().int().min(0).max(1_000_000).default(0),
      /** Records the collector could not use (at most 500 are kept). */
      rejected: z
        .array(
          z
            .object({
              externalId: optionalText(200),
              reasons: z.array(z.object({ path: optionalText(200), message: text(500) }).strict()).min(1).max(20),
              record: z.unknown().optional(),
            })
            .strict(),
        )
        .max(500)
        .default([]),
      errorMessage: optionalText(1000),
    })
    .strict(),
});
