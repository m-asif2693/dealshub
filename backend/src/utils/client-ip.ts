import { isIP } from 'node:net';
import type { Request } from 'express';

/**
 * Header our own Next.js server uses to pass the visitor's IP address when it calls the API on
 * the visitor's behalf (sign-in, admin actions). Honoured ONLY on requests that carry the valid
 * internal API key; anyone else sending it is ignored.
 */
export const CLIENT_IP_HEADER = 'x-dealshub-client-ip';

/** The best-known IP address of the end user behind this request. */
export function getClientIp(req: Request): string {
  if (req.isInternalRequest === true) {
    const forwarded = req.get(CLIENT_IP_HEADER)?.trim();
    if (forwarded && isIP(forwarded) !== 0) return forwarded;
  }
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}
