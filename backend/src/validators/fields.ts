import { z } from 'zod';

/**
 * Field schemas shared by admin forms. Empty strings (an untouched optional form field) become
 * null, which means "not set".
 */
function emptyToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

/** Optional free text, trimmed; "" and null both mean "not set". */
export function optionalTextSchema(max: number) {
  return z.preprocess(emptyToNull, z.string().trim().max(max, `Use at most ${max} characters`).nullable());
}

/** Optional http(s) URL with a real domain name; "" and null both mean "not set". */
export const optionalWebUrlSchema = z.preprocess(
  emptyToNull,
  z
    .url({ protocol: /^https?$/, hostname: z.regexes.domain, error: 'Enter a full web address starting with https://' })
    .max(2048, 'This web address is too long')
    .transform((value) => new URL(value).toString())
    .nullable(),
);

/** "true"/"false" query parameters. */
export const booleanQuerySchema = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Archive filter for admin lists. */
export const archiveStatusSchema = z.enum(['active', 'archived', 'all']).default('active');

export function archivedFilter(status: 'active' | 'archived' | 'all'): boolean | undefined {
  if (status === 'active') return false;
  if (status === 'archived') return true;
  return undefined;
}

/** Optional ISO country code ("ca" -> "CA"); "" and null both mean "none" (e.g. "all countries"). */
export const optionalCountryCodeSchema = z.preprocess(
  emptyToNull,
  z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Choose a country').nullable(),
);

/** Optional record id; "" and null both mean "none". */
export const optionalObjectIdSchema = z.preprocess(emptyToNull, z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id').nullable());
