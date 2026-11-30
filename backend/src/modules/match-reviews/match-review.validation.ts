import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination';
import { objectIdSchema } from '../../validators/common';
import { optionalTextSchema } from '../../validators/fields';

export const listMatchReviewsRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    status: z.enum(['pending', 'merged', 'distinct', 'obsolete', 'resolved', 'all']).default('pending'),
  }),
});

export const matchReviewIdParamsSchema = z.object({
  params: z.object({ reviewId: objectIdSchema }),
});

export const productReviewsParamsSchema = z.object({
  params: z.object({ productId: objectIdSchema }),
});

export const resolveMatchReviewRequestSchema = z.object({
  params: z.object({ reviewId: objectIdSchema }),
  body: z
    .object({
      decision: z.enum(['merge', 'distinct'], { error: 'Choose "same product" or "different products"' }),
      keepProductId: objectIdSchema.optional(),
      note: optionalTextSchema(500).optional(),
    })
    .strict(),
});
