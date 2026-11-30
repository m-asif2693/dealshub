import { Router } from 'express';
import { optionalAuth, requireAuth } from '../../middleware/authenticate';
import { noStore } from '../../middleware/cache-control';
import {
  type AuthRateLimitOptions,
  createLoginRateLimiters,
  createRefreshRateLimiter,
} from '../../middleware/rate-limit';
import { authController } from './auth.controller';

export function buildAuthRoutes(limits: AuthRateLimitOptions): Router {
  const router = Router();
  router.use(noStore);
  router.post('/login', ...createLoginRateLimiters(limits), authController.login);
  router.post('/refresh', createRefreshRateLimiter(limits), authController.refresh);
  router.post('/logout', optionalAuth, authController.logout);
  router.post('/logout-all', requireAuth, authController.logoutAll);
  return router;
}
