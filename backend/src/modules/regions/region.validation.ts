import { z } from 'zod';
import { countrySlugSchema } from '../../validators/common';

export const listRegionsRequestSchema = z.object({
  query: z.object({ country: countrySlugSchema }),
});
