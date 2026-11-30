import type { Request } from 'express';
import { AppError } from '../../utils/app-error';
import { getClientIp } from '../../utils/client-ip';

/** Who is performing a change, carried from the HTTP layer (or a CLI) into services. */
export interface ActorContext {
  userId: string | null;
  role: string;
  label: string | null;
  requestId: string | null;
  ipAddress: string | null;
}

/** The authenticated user behind an API request. Requires `requireAuth` to have run. */
export function actorFromRequest(req: Request): ActorContext {
  if (!req.auth) throw AppError.internal(new Error('actorFromRequest() used on an unauthenticated route'));
  return {
    userId: req.auth.userId,
    role: req.auth.role,
    label: null,
    requestId: req.id === undefined ? null : String(req.id),
    ipAddress: getClientIp(req),
  };
}

/** Changes made outside an HTTP request, e.g. `npm run admin:create`. */
export function systemActor(label: string): ActorContext {
  return { userId: null, role: 'system', label, requestId: null, ipAddress: null };
}
