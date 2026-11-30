import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export const INTERNAL_API_KEY_HEADER = 'x-internal-api-key';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Marks requests that carry the shared INTERNAL_API_KEY (sent only by our own Next.js server
 * for server-side rendering) so they can bypass per-IP rate limiting.
 *
 * The key is compared in constant time. It grants NO user privileges; authorization of
 * users and admins is handled separately.
 */
export function createInternalRequestDetector(apiKey: string | undefined): RequestHandler {
  const expected = apiKey ? sha256(apiKey) : null;
  return (req, _res, next) => {
    req.isInternalRequest = false;
    const provided = req.get(INTERNAL_API_KEY_HEADER);
    if (expected && provided) {
      req.isInternalRequest = timingSafeEqual(expected, sha256(provided));
    }
    next();
  };
}
