import { z } from 'zod';
import { countrySlugSchema, postalCodeInputSchema, slugSchema } from '../../validators/common';

/** country/region/city slugs plus an optional postal code, as sent in a query string. */
export const locationInputSchema = z.object({
  country: countrySlugSchema,
  region: slugSchema,
  city: slugSchema,
  postalCode: postalCodeInputSchema.optional(),
});

export const resolveLocationRequestSchema = z.object({
  query: locationInputSchema,
});
