import { z } from 'zod';
import { optionalTextSchema, optionalWebUrlSchema } from '../../validators/fields';
import { IMAGE_PERMISSION_BASES } from './catalogue-image';

/** Multipart text fields sent with a product or category image upload. */
export const catalogueImageUploadBodySchema = z.object({
  permissionBasis: z.enum(IMAGE_PERMISSION_BASES, { error: 'Choose why DealsHub may display this image' }),
  permissionNotes: optionalTextSchema(1000).optional(),
  sourceUrl: optionalWebUrlSchema.optional(),
  permissionConfirmed: z.literal('true', { error: 'Confirm that DealsHub has permission to display this image' }),
});
