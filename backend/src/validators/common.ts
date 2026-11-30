import { z } from 'zod';
import { MAX_SLUG_LENGTH, SLUG_PATTERN } from '../utils/slug';

/** Reusable zod schemas for request validation. */

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Required')
  .max(MAX_SLUG_LENGTH)
  .regex(SLUG_PATTERN, 'Must contain only lowercase letters, numbers and single hyphens');

/** Country URL segment: the lowercase ISO 3166-1 alpha-2 code, e.g. "ca". */
export const countrySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2}$/, 'Must be a two-letter country code');

/** Raw postal/ZIP code as typed by a user; format is validated per country later. */
export const postalCodeInputSchema = z
  .string()
  .trim()
  .min(3, 'Postal code is too short')
  .max(12, 'Postal code is too long')
  .regex(/^[A-Za-z0-9 -]+$/, 'Postal code may contain only letters, digits, spaces and hyphens');

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid id');
