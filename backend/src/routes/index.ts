import { Router } from 'express';
import { env } from '../config/env';
import type { AuthRateLimitOptions } from '../middleware/rate-limit';
import { buildAdminRouter } from '../modules/admin/admin.routes';
import { accountUserRoutes, buildAccountAuthRoutes } from '../modules/accounts/account.routes';
import { buildAuthRoutes } from '../modules/auth/auth.routes';
import { compareRoutes } from '../modules/compare/compare.routes';
import { meRoutes } from '../modules/me/me.routes';
import { categoryRoutes } from '../modules/categories/category.routes';
import { buildCollectorRouter } from '../modules/collection/collection.routes';
import { cityRoutes } from '../modules/cities/city.routes';
import { countryRoutes } from '../modules/countries/country.routes';
import { dealRoutes } from '../modules/deals/deal.routes';
import { flyerRoutes } from '../modules/flyers/flyer.routes';
import { locationRoutes } from '../modules/locations/location.routes';
import { mediaRoutes } from '../modules/media/media.routes';
import { productRoutes } from '../modules/products/product.routes';
import { regionRoutes } from '../modules/regions/region.routes';
import { retailerRoutes } from '../modules/retailers/retailer.routes';
import { searchRoutes } from '../modules/search/search.routes';
import { storeRoutes } from '../modules/stores/store.routes';
import { userRoutes } from '../modules/users/user.routes';
import { sendSuccess } from '../utils/api-response';

export interface ApiRouterOptions {
  authRateLimit: AuthRateLimitOptions;
}

/**
 * Version 1 of the REST API, mounted at /api/v1.
 * Modules from later phases (flyers, user features, ...) register here.
 */
export function buildApiV1Router(options: ApiRouterOptions): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    sendSuccess(res, { name: 'DealsHub API', apiVersion: 'v1', build: env.APP_VERSION });
  });

  router.use('/countries', countryRoutes);
  router.use('/regions', regionRoutes);
  router.use('/cities', cityRoutes);
  router.use('/locations', locationRoutes);
  router.use('/retailers', retailerRoutes);
  router.use('/stores', storeRoutes);
  router.use('/categories', categoryRoutes);
  router.use('/products', productRoutes);
  router.use('/deals', dealRoutes);
  router.use('/flyers', flyerRoutes);
  router.use('/search', searchRoutes);
  router.use('/media', mediaRoutes);
  router.use('/compare', compareRoutes);
  router.use('/auth', buildAuthRoutes(options.authRateLimit));
  router.use('/auth', buildAccountAuthRoutes(options.authRateLimit));
  router.use('/users', userRoutes);
  router.use('/users', accountUserRoutes);
  router.use('/me', meRoutes);
  router.use('/admin', buildAdminRouter());
  // Collectors only (service credential): the data-collection protocol.
  router.use('/scraping', buildCollectorRouter());

  return router;
}
