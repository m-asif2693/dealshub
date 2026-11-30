import type { CurrentUserDto } from '../users/user.dto';
import type { UserRole } from '../users/user.model';

/** Attached to `req.auth` by `requireAuth`. Role and status always come from the database. */
export interface AuthPrincipal {
  userId: string;
  sessionId: string;
  role: UserRole;
  name: string;
  email: string;
}

export interface ClientInfo {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
  /**
   * The new refresh token. `null` when a refresh arrived within the short grace period after the
   * same token was already rotated (parallel requests): the caller keeps the token it received
   * from the first rotation.
   */
  refreshToken: string | null;
  refreshTokenExpiresAt: string;
}

export interface AuthResult {
  user: CurrentUserDto;
  session: SessionTokens;
}
