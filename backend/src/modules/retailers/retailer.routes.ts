import { Router } from 'express';
import { requirePermission } from '../../middleware/authenticate';
import { publicCache } from '../../middleware/cache-control';
import { requireLocation } from '../../middleware/require-location';
import { singleImageUpload } from '../../middleware/upload';
import { adminRetailerController, retailerController } from './retailer.controller';

/** Public, location-scoped retailer data. */
export const retailerRoutes = Router();
retailerRoutes.get('/', publicCache(60), requireLocation('query'), retailerController.listForCity);
retailerRoutes.get('/:retailerSlug', publicCache(60), retailerController.get);

/** Mounted under /admin (authentication and admin access are checked there). */
export const adminRetailerRoutes = Router();
const canRead = requirePermission('retailers:read');
const canWrite = requirePermission('retailers:write');

adminRetailerRoutes.get('/', canRead, adminRetailerController.list);
adminRetailerRoutes.post('/', canWrite, adminRetailerController.create);
adminRetailerRoutes.get('/:retailerId', canRead, adminRetailerController.get);
adminRetailerRoutes.patch('/:retailerId', canWrite, adminRetailerController.update);
adminRetailerRoutes.delete('/:retailerId', canWrite, adminRetailerController.remove);
adminRetailerRoutes.post('/:retailerId/archive', canWrite, adminRetailerController.archive);
adminRetailerRoutes.post('/:retailerId/restore', canWrite, adminRetailerController.restore);
adminRetailerRoutes.post('/:retailerId/logo', canWrite, singleImageUpload('logo'), adminRetailerController.uploadLogo);
adminRetailerRoutes.delete('/:retailerId/logo', canWrite, adminRetailerController.removeLogo);
