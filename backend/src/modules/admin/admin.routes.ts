import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../middleware/authenticate';
import { noStore } from '../../middleware/cache-control';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { paginationQuerySchema } from '../../utils/pagination';
import { objectIdSchema } from '../../validators/common';
import { parseRequest } from '../../validators/request';
import { AUDIT_ENTITY_TYPES } from '../audit/audit-log.model';
import { auditService } from '../audit/audit.service';
import { adminBrandAliasRoutes } from '../brand-aliases/brand-alias.service';
import { hasPermission } from '../auth/permissions';
import { adminCategoryRoutes } from '../categories/category.routes';
import { adminCollectionRoutes } from '../collection/collection.routes';
import { adminDealRoutes } from '../deals/deal.routes';
import { dealService } from '../deals/deal.service';
import { categoryService } from '../categories/category.service';
import { adminFlyerRoutes } from '../flyers/flyer.routes';
import { flyerService } from '../flyers/flyer.service';
import { adminListingReviewRoutes, pendingListingCount } from '../listing-reviews/listing-review.routes';
import { adminLocationService } from '../locations/admin-location.service';
import { adminMatchReviewRoutes } from '../match-reviews/match-review.routes';
import { matchReviewService } from '../match-reviews/match-review.service';
import { adminProductRoutes } from '../products/product.routes';
import { productService } from '../products/product.service';
import { adminRetailerRoutes } from '../retailers/retailer.routes';
import { retailerService } from '../retailers/retailer.service';
import { adminStoreRoutes } from '../stores/store.routes';
import { adminSourceRoutes } from '../sources/source.routes';
import { sourceService } from '../sources/source.service';
import { storeService } from '../stores/store.service';

const listAuditLogsRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
    entityId: objectIdSchema.optional(),
    actorUserId: objectIdSchema.optional(),
  }),
});

const RECENT_ACTIVITY_LIMIT = 8;

/**
 * /api/v1/admin - every route requires a valid access token and the `admin:access` permission;
 * individual routes add finer permissions. Responses are never cached.
 */
export function buildAdminRouter(): Router {
  const router = Router();
  router.use(noStore, requireAuth, requirePermission('admin:access'));

  /** Real counts for the dashboard home (no hard-coded analytics). */
  router.get('/overview', async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const [retailers, stores, categories, products, pendingReviews, deals, sources, pendingListings, flyers, recentActivity] = await Promise.all([
      retailerService.summary(),
      storeService.summary(),
      categoryService.summary(),
      productService.summary(),
      matchReviewService.pendingCount(),
      dealService.summary(),
      sourceService.summary(),
      pendingListingCount(),
      flyerService.summary(),
      hasPermission(req.auth.role, 'audit:read') ? auditService.recent(RECENT_ACTIVITY_LIMIT) : Promise.resolve(null),
    ]);
    sendSuccess(res, {
      retailers,
      stores,
      categories,
      products,
      matchReviews: { pending: pendingReviews },
      listingReviews: { pending: pendingListings },
      deals,
      sources,
      flyers,
      recentActivity,
    });
  });

  router.get('/locations', requirePermission('locations:read'), async (_req: Request, res: Response) => {
    sendSuccess(res, await adminLocationService.getTree());
  });

  router.get('/audit-logs', requirePermission('audit:read'), async (req: Request, res: Response) => {
    const { query } = parseRequest(listAuditLogsRequestSchema, req);
    const { items, meta } = await auditService.list(query, query);
    sendSuccess(res, items, { meta: { ...meta } });
  });

  router.use('/retailers', adminRetailerRoutes);
  router.use('/stores', adminStoreRoutes);
  router.use('/categories', adminCategoryRoutes);
  router.use('/products', adminProductRoutes);
  router.use('/match-reviews', adminMatchReviewRoutes);
  router.use('/deals', adminDealRoutes);
  router.use('/sources', adminSourceRoutes);
  router.use('/flyers', adminFlyerRoutes);
  router.use('/listing-reviews', adminListingReviewRoutes);
  router.use('/brand-aliases', adminBrandAliasRoutes);
  router.use('/', adminCollectionRoutes);
  return router;
}
