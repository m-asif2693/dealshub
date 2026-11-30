import { Router } from 'express';
import { requirePermission } from '../../middleware/authenticate';
import { matchReviewController } from './match-review.controller';

/** Mounted under /admin/match-reviews (authentication and admin access are checked there). */
export const adminMatchReviewRoutes = Router();
const canRead = requirePermission('products:read');
const canReview = requirePermission('matches:review');

adminMatchReviewRoutes.get('/', canRead, matchReviewController.list);
adminMatchReviewRoutes.get('/scan', canRead, matchReviewController.scanStatus);
adminMatchReviewRoutes.post('/scan', canReview, matchReviewController.requestScan);
adminMatchReviewRoutes.get('/for-product/:productId', canRead, matchReviewController.forProduct);
adminMatchReviewRoutes.get('/:reviewId', canRead, matchReviewController.get);
adminMatchReviewRoutes.post('/:reviewId/resolve', canReview, matchReviewController.resolve);
