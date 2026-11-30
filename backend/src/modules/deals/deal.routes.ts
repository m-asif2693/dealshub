import { Router } from 'express';
import { requirePermission } from '../../middleware/authenticate';
import { publicCache } from '../../middleware/cache-control';
import { adminDealController, dealController } from './deal.controller';

/** Public, location-scoped deals. Only active, verified, currently running offers are returned. */
export const dealRoutes = Router();
dealRoutes.get('/', publicCache(60), dealController.list);
dealRoutes.get('/facets', publicCache(60), dealController.facets);
dealRoutes.get('/collections/:name', publicCache(60), dealController.collection);

/** Mounted under /admin/deals (authentication and admin access are checked there). */
export const adminDealRoutes = Router();
const canRead = requirePermission('deals:read');
const canWrite = requirePermission('deals:write');
const canReview = requirePermission('deals:review');

adminDealRoutes.get('/', canRead, adminDealController.list);
adminDealRoutes.post('/', canWrite, adminDealController.create);
adminDealRoutes.get('/:dealId', canRead, adminDealController.get);
adminDealRoutes.patch('/:dealId', canWrite, adminDealController.update);
adminDealRoutes.delete('/:dealId', canWrite, adminDealController.remove);
adminDealRoutes.post('/:dealId/actions', canReview, adminDealController.act);
