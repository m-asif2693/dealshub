import type { Request } from 'express';
import type { z } from 'zod';
import { AppError, type ErrorDetail } from '../utils/app-error';

/** Converts zod issues into the API's `error.details` shape. */
export function toErrorDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
    code: issue.code,
  }));
}

/**
 * Validates `{ params, query, body }` of a request against a zod schema and returns the
 * typed, parsed result. Throws a 400 VALIDATION_ERROR AppError on failure.
 *
 * Usage in a controller:
 *   const { query } = parseRequest(listCitiesRequestSchema, req);
 */
export function parseRequest<TSchema extends z.ZodType>(schema: TSchema, req: Request): z.output<TSchema> {
  const result = schema.safeParse({ params: req.params, query: req.query, body: req.body });
  if (!result.success) {
    throw AppError.validation(toErrorDetails(result.error));
  }
  return result.data;
}
