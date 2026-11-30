import type { Request, RequestHandler, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { buildErrorBody } from '../utils/api-response';
import { ErrorCodes } from '../utils/app-error';
import { getClientIp } from '../utils/client-ip';

export interface RateLimitOptions {
  windowMs: number;
  limit: number;
}

export interface AuthRateLimitOptions {
  windowMs: number;
  /** Failed sign-ins per client IP per window. */
  loginPerIp: number;
  /** Failed sign-ins per email address per window (existing or not, so it reveals nothing). */
  loginPerEmail: number;
  /** Session refreshes per client IP per window. */
  refreshPerIp: number;
  /** Registrations and password-reset requests per client IP per window (Phase 7). */
  accountPerIp?: number | undefined;
  /** Password-reset emails requested per email address per window (Phase 7). */
  resetPerEmail?: number | undefined;
}

export const DEFAULT_AUTH_RATE_LIMITS: AuthRateLimitOptions = {
  windowMs: 15 * 60 * 1000,
  loginPerIp: 20,
  loginPerEmail: 5,
  refreshPerIp: 300,
  accountPerIp: 30,
  resetPerEmail: 5,
};

const SIGN_IN_LIMIT_MESSAGE = 'Too many sign-in attempts. Please wait 15 minutes and try again.';

function sendRateLimited(message: string) {
  return (req: Request, res: Response, _next: unknown, options: { statusCode: number }) => {
    res
      .status(options.statusCode)
      .json(
        buildErrorBody(ErrorCodes.RATE_LIMITED, message, {
          requestId: req.id === undefined ? undefined : String(req.id),
        }),
      );
  };
}

/** Rate-limit key for the end user's IP (IPv6 addresses are grouped by /56 subnet). */
function clientIpKey(req: Request): string {
  return ipKeyGenerator(getClientIp(req));
}

/**
 * Per-client-IP rate limiter for the public API.
 *
 * Uses the in-memory store, which is per instance. Before running more than one API
 * instance in production this must move to a Redis-backed store (tracked in docs/ROADMAP.md).
 */
export function createApiRateLimiter({ windowMs, limit }: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.isInternalRequest === true,
    handler: sendRateLimited('Too many requests. Please try again shortly.'),
  });
}

/**
 * Stricter limits for sign-in. Unlike the general limiter these also apply to requests relayed by
 * our Next.js server, keyed by the visitor's IP it forwards. Successful sign-ins do not count.
 */
export function createLoginRateLimiters(options: AuthRateLimitOptions): RequestHandler[] {
  const byIp = rateLimit({
    windowMs: options.windowMs,
    limit: options.loginPerIp,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: clientIpKey,
    handler: sendRateLimited(SIGN_IN_LIMIT_MESSAGE),
  });
  const byEmail = rateLimit({
    windowMs: options.windowMs,
    limit: options.loginPerEmail,
    skipSuccessfulRequests: true,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
      return typeof email === 'string' ? `email:${email.trim().toLowerCase().slice(0, 254)}` : 'email:<invalid>';
    },
    handler: sendRateLimited(SIGN_IN_LIMIT_MESSAGE),
  });
  return [byIp, byEmail];
}

export function createRefreshRateLimiter(options: AuthRateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.refreshPerIp,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: clientIpKey,
    handler: sendRateLimited('Too many requests. Please try again shortly.'),
  });
}

/**
 * Registrations and password-reset requests (Phase 7): per client IP, and reset requests also per
 * email address (existing or not, so the limit reveals nothing). Every request counts.
 */
export function createAccountRateLimiters(options: AuthRateLimitOptions, perEmail: boolean): RequestHandler[] {
  const message = 'Too many attempts. Please wait 15 minutes and try again.';
  const byIp = rateLimit({
    windowMs: options.windowMs,
    limit: options.accountPerIp ?? DEFAULT_AUTH_RATE_LIMITS.accountPerIp!,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: clientIpKey,
    handler: sendRateLimited(message),
  });
  if (!perEmail) return [byIp];
  const byEmail = rateLimit({
    windowMs: options.windowMs,
    limit: options.resetPerEmail ?? DEFAULT_AUTH_RATE_LIMITS.resetPerEmail!,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
      return typeof email === 'string' ? `reset:${email.trim().toLowerCase().slice(0, 254)}` : 'reset:<invalid>';
    },
    handler: sendRateLimited(message),
  });
  return [byIp, byEmail];
}
