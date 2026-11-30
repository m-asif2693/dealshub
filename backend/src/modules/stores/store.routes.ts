import { Router } from 'express';
import { requirePermission } from '../../middleware/authenticate';
import { publicCache } from '../../middleware/cache-control';
import { adminStoreController, storeController } from './store.controller';

/** Public, location-scoped store data. */
export const storeRoutes = Router();
storeRoutes.get('/', publicCache(60), storeController.list);
storeRoutes.get('/:storeSlug', publicCache(60), storeController.get);

/** Mounted under /admin (authentication and admin access are checked there). */
export const adminStoreRoutes = Router();
const canRead = requirePermission('stores:read');
const canWrite = requirePermission('stores:write');

adminStoreRoutes.get('/', canRead, adminStoreController.list);
adminStoreRoutes.post('/', canWrite, adminStoreController.create);
adminStoreRoutes.get('/:storeId', canRead, adminStoreController.get);
adminStoreRoutes.patch('/:storeId', canWrite, adminStoreController.update);
adminStoreRoutes.post('/:storeId/archive', canWrite, adminStoreController.archive);
adminStoreRoutes.post('/:storeId/restore', canWrite, adminStoreController.restore);
