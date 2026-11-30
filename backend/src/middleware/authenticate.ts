import type { Request, RequestHandler } from 'express';
import { authService } from '../modules/auth/auth.service';
import { hasPermission, type Permission } from '../modules/auth/permissions';
import { AppError } from '../utils/app-error';

/**
 * The API authenticates with `Authorization: Bearer <access token>` only. Browsers never hold
 * tokens: the Next.js server keeps them in httpOnly cookies on the web origin and calls the API
 * on the user's behalf. Because the API reads no auth cookies, cross-site request forgery
 * cannot ride on a browser's ambient credentials here.
 */
export function extractBearerToken(req: Request): string | null {
  const header = req.get('authorization');
  if (!header) return null;
  const match = /^Bearer ([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/.exec(header.trim());
  return match?.[1] ?? null;
}

/** Requires a valid access token; sets `req.auth`. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) throw AppError.unauthorized();
  req.auth = await authService.authenticate(token);
  next();
};

/** Sets `req.auth` when a valid token is present; anonymous requests continue unauthenticated. */
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (token) {
    try {
      req.auth = await authService.authenticate(token);
    } catch {
      req.auth = undefined;
    }
  }
  next();
};

/** Requires every listed permission. Use after `requireAuth`. */
export function requirePermission(...permissions: Permission[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw AppError.unauthorized();
    const role = req.auth.role;
    if (!permissions.every((permission) => hasPermission(role, permission))) {
      throw AppError.forbidden();
    }
    next();
  };
}
