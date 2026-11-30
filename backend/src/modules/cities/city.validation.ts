import { z } from 'zod';
import { countrySlugSchema, slugSchema } from '../../validators/common';

export const listCitiesRequestSchema = z.object({
  query: z.object({ country: countrySlugSchema, region: slugSchema }),
});
