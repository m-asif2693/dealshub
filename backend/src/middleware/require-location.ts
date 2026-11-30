import type { RequestHandler } from 'express';
import { locationService } from '../modules/locations/location.service';
import { locationInputSchema } from '../modules/locations/location.validation';
import { AppError } from '../utils/app-error';
import { toErrorDetails } from '../validators/request';

/**
 * Resolves `country`, `region`, `city` (and optional `postalCode`) from the query string or
 * route params, validates the hierarchy against the database and attaches the result to
 * `req.location`. Every location-based endpoint must use this instead of trusting IDs or
 * slugs sent by the client.
 */
export function requireLocation(source: 'query' | 'params' = 'query'): RequestHandler {
  return async (req, _res, next) => {
    const result = locationInputSchema.safeParse(source === 'query' ? req.query : req.params);
    if (!result.success) {
      throw AppError.validation(toErrorDetails(result.error));
    }
    req.location = await locationService.resolve(result.data);
    next();
  };
}
