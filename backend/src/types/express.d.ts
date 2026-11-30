import type { AuthPrincipal } from '../modules/auth/auth.types';
import type { LocationContext } from '../modules/locations/location.types';

declare module 'express-serve-static-core' {
  interface Request {
    /** The authenticated user and session, set by `requireAuth` / `optionalAuth`. */
    auth?: AuthPrincipal | undefined;
    /** True when the request carries a valid `x-internal-api-key` (e.g. Next.js server rendering). */
    isInternalRequest?: boolean;
    /** Resolved and validated country/region/city context, set by `requireLocation()`. */
    location?: LocationContext;
  }
}
