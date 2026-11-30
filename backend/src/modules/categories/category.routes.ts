import { Router } from 'express';
import { requirePermission } from '../../middleware/authenticate';
import { publicCache } from '../../middleware/cache-control';
import { singleImageUpload } from '../../middleware/upload';
import { CATALOGUE_IMAGE_MAX_UPLOAD_BYTES } from '../media/image';
import { adminCategoryController, categoryController } from './category.controller';

/** Public, location-scoped categories. */
export const categoryRoutes = Router();
categoryRoutes.get('/', publicCache(60), categoryController.list);
categoryRoutes.get('/:categorySlug', publicCache(60), categoryController.get);

/** Mounted under /admin (authentication and admin access are checked there). */
export const adminCategoryRoutes = Router();
const canRead = requirePermission('categories:read');
const canWrite = requirePermission('categories:write');

adminCategoryRoutes.get('/', canRead, adminCategoryController.tree);
adminCategoryRoutes.post('/', canWrite, adminCategoryController.create);
adminCategoryRoutes.get('/:categoryId', canRead, adminCategoryController.get);
adminCategoryRoutes.patch('/:categoryId', canWrite, adminCategoryController.update);
adminCategoryRoutes.delete('/:categoryId', canWrite, adminCategoryController.remove);
adminCategoryRoutes.post('/:categoryId/move', canWrite, adminCategoryController.move);
adminCategoryRoutes.post(
  '/:categoryId/image',
  canWrite,
  singleImageUpload('image', CATALOGUE_IMAGE_MAX_UPLOAD_BYTES),
  adminCategoryController.uploadImage,
);
adminCategoryRoutes.delete('/:categoryId/image', canWrite, adminCategoryController.removeImage);
