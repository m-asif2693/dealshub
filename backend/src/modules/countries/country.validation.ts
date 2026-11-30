import { z } from 'zod';
import { countrySlugSchema } from '../../validators/common';

export const getCountryRequestSchema = z.object({
  params: z.object({ countrySlug: countrySlugSchema }),
});
