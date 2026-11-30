import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env, getAllowedOrigins, parseTrustProxy } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { createInternalRequestDetector } from './middleware/internal-request';
import {
  type AuthRateLimitOptions,
  createApiRateLimiter,
  DEFAULT_AUTH_RATE_LIMITS,
  type RateLimitOptions,
} from './middleware/rate-limit';
import { requestLogger } from './middleware/request-logger';
import { healthRoutes } from './modules/health/health.routes';
import { buildApiV1Router } from './routes';

export interface CreateAppOptions {
  rateLimit?: RateLimitOptions;
  /** Sign-in limits (tests lower or raise them). */
  authRateLimit?: AuthRateLimitOptions;
}

/**
 * Builds the Express application without opening a port or connecting to databases,
 * so tests can exercise the full HTTP stack in-process.
 */
export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const allowedOrigins = new Set(getAllowedOrigins());

  app.disable('x-powered-by');
  app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));
  // Express 5 default ("simple") parses `a[b]=c` as a literal key, never into nested objects.
  app.set('query parser', 'simple');

  app.use(requestLogger);
  app.use(helmet());
  app.use(
    cors({
      // Requests without an Origin header (server-to-server, curl) are not CORS requests.
      origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
      credentials: true,
      maxAge: 600,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());

  app.use('/health', healthRoutes);

  app.use(
    '/api/v1',
    createInternalRequestDetector(env.INTERNAL_API_KEY),
    createApiRateLimiter(options.rateLimit ?? { windowMs: env.RATE_LIMIT_WINDOW_MS, limit: env.RATE_LIMIT_MAX }),
    buildApiV1Router({ authRateLimit: options.authRateLimit ?? DEFAULT_AUTH_RATE_LIMITS }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
