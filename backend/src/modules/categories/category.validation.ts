import { z } from 'zod';
import { objectIdSchema, slugSchema } from '../../validators/common';
import { optionalCountryCodeSchema, optionalObjectIdSchema, optionalTextSchema } from '../../validators/fields';
import { catalogueImageUploadBodySchema } from '../media/catalogue-image.validation';
import { locationInputSchema } from '../locations/location.validation';
import { CATEGORY_ICONS } from './category.model';

const categoryFields = {
  name: z.string({ error: 'Enter a name' }).trim().min(2, 'Use at least 2 characters').max(80, 'Use at most 80 characters'),
  slug: slugSchema,
  description: optionalTextSchema(500),
  /** null for a top-level category. */
  parentId: optionalObjectIdSchema,
  /** null = available in every country. */
  countryCode: optionalCountryCodeSchema,
  icon: z.enum(CATEGORY_ICONS, { error: 'Choose an icon' }),
  enabled: z.boolean(),
};

export const createCategoryRequestSchema = z.object({
  body: z
    .object({
      ...categoryFields,
      slug: categoryFields.slug.optional(),
      description: categoryFields.description.optional(),
      parentId: categoryFields.parentId.optional(),
      countryCode: categoryFields.countryCode.optional(),
      icon: categoryFields.icon.default('shopping-basket'),
      enabled: categoryFields.enabled.default(true),
    })
    .strict(),
});

export const updateCategoryRequestSchema = z.object({
  params: z.object({ categoryId: objectIdSchema }),
  body: z
    .object(categoryFields)
    .partial()
    .strict()
    .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to update'),
});

export const categoryIdParamsSchema = z.object({
  params: z.object({ categoryId: objectIdSchema }),
});

export const moveCategoryRequestSchema = z.object({
  params: z.object({ categoryId: objectIdSchema }),
  body: z.object({ direction: z.enum(['up', 'down'], { error: 'Choose up or down' }) }).strict(),
});

export const uploadCategoryImageRequestSchema = z.object({
  params: z.object({ categoryId: objectIdSchema }),
  body: catalogueImageUploadBodySchema,
});

export const listCategoriesRequestSchema = z.object({ query: locationInputSchema });

export const getCategoryRequestSchema = z.object({
  params: z.object({ categorySlug: slugSchema }),
  query: locationInputSchema,
});
