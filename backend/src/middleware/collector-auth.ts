import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { AppError, ErrorCodes } from '../utils/app-error';

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Collectors authenticate with `Authorization: Bearer <COLLECTOR_API_TOKEN>` (a service credential,
 * separate from staff sign-in and from the web server's key). Compared in constant time. Without a
 * configured token, data collection is switched off.
 */
export function requireCollector(token: string | undefined = env.COLLECTOR_API_TOKEN): RequestHandler {
  const expected = token ? digest(token) : null;
  return (req, _res, next) => {
    if (!expected) {
      throw new AppError(503, ErrorCodes.SERVICE_UNAVAILABLE, 'Data collection is not configured on this server (COLLECTOR_API_TOKEN is not set)');
    }
    const match = /^Bearer (\S{32,512})$/.exec(req.get('authorization')?.trim() ?? '');
    if (!match || !timingSafeEqual(digest(match[1]!), expected)) throw AppError.unauthorized('A valid collector credential is required');
    next();
  };
}
