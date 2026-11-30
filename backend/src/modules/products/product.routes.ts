import { Router } from 'express';
import { requirePermission } from '../../middleware/authenticate';
import { publicCache } from '../../middleware/cache-control';
import { singleImageUpload } from '../../middleware/upload';
import { dealController } from '../deals/deal.controller';
import { CATALOGUE_IMAGE_MAX_UPLOAD_BYTES } from '../media/image';
import { adminProductController, productController } from './product.controller';

/** Public, location-scoped catalogue products. */
export const productRoutes = Router();
productRoutes.get('/', publicCache(60), productController.list);
productRoutes.get('/:productSlug', publicCache(60), productController.get);
productRoutes.get('/:productSlug/offers', publicCache(60), dealController.productOffers);
productRoutes.get('/:productSlug/price-history', publicCache(300), dealController.priceHistory);

/** Mounted under /admin (authentication and admin access are checked there). */
export const adminProductRoutes = Router();
const canRead = requirePermission('products:read');
const canWrite = requirePermission('products:write');

adminProductRoutes.get('/', canRead, adminProductController.list);
adminProductRoutes.post('/', canWrite, adminProductController.create);
adminProductRoutes.get('/brands', canRead, adminProductController.brands);
adminProductRoutes.post('/match-preview', canRead, adminProductController.matchPreview);
adminProductRoutes.get('/:productId', canRead, adminProductController.get);
adminProductRoutes.patch('/:productId', canWrite, adminProductController.update);
adminProductRoutes.delete('/:productId', canWrite, adminProductController.remove);
adminProductRoutes.post('/:productId/archive', canWrite, adminProductController.archive);
adminProductRoutes.post('/:productId/restore', canWrite, adminProductController.restore);
adminProductRoutes.post('/:productId/merge', canWrite, adminProductController.merge);
adminProductRoutes.post(
  '/:productId/image',
  canWrite,
  singleImageUpload('image', CATALOGUE_IMAGE_MAX_UPLOAD_BYTES),
  adminProductController.uploadImage,
);
adminProductRoutes.delete('/:productId/image', canWrite, adminProductController.removeImage);
