import { Types } from 'mongoose';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError, ErrorCodes } from '../../utils/app-error';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { currentUserDto } from '../users/user.dto';
import type { UserRecord } from '../users/user.model';
import { type UserRepository, userRepository } from '../users/user.repository';
import type { AuthPrincipal, AuthResult, ClientInfo } from './auth.types';
import { verifyAgainstDummyHash, verifyPassword } from './password.service';
import type { SessionRecord } from './session.model';
import { type SessionRepository, sessionRepository } from './session.repository';
import { generateRefreshToken, hashToken, signAccessToken, verifyAccessToken } from './token.service';

/** Consecutive failures before an account is locked (complements the per-IP/per-email limiters). */
export const MAX_FAILED_LOGINS = 10;
export const LOCKOUT_MS = 15 * 60 * 1000;
/**
 * A refresh token presented again within this window after it was rotated is treated as a
 * parallel request from the same browser (e.g. several tabs), not as theft.
 */
export const REFRESH_REUSE_GRACE_MS = 20_000;

const DAY_MS = 24 * 60 * 60 * 1000;

function invalidCredentials(): AppError {
  return AppError.unauthorized('Email or password is incorrect', ErrorCodes.INVALID_CREDENTIALS);
}

function invalidSession(): AppError {
  return AppError.unauthorized('Your session has ended. Please sign in again.', ErrorCodes.INVALID_SESSION);
}

function suspended(): AppError {
  return new AppError(403, ErrorCodes.ACCOUNT_SUSPENDED, 'This account is suspended. Contact an administrator.');
}

export function tooManySignInAttempts(): AppError {
  return new AppError(429, ErrorCodes.RATE_LIMITED, 'Too many sign-in attempts. Please wait 15 minutes and try again.');
}

function truncate(value: string | null, max: number): string | null {
  return value ? value.slice(0, max) : null;
}

export class AuthService {
  constructor(
    private readonly users: UserRepository = userRepository,
    private readonly sessions: SessionRepository = sessionRepository,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async login(email: string, password: string, client: ClientInfo): Promise<AuthResult> {
    const now = this.clock();
    const user = await this.users.findByEmailWithPassword(email);
    if (!user?.passwordHash) {
      await verifyAgainstDummyHash(password);
      throw invalidCredentials();
    }
    if (user.lockedUntil && user.lockedUntil > now) {
      throw tooManySignInAttempts();
    }

    if (!(await verifyPassword(user.passwordHash, password))) {
      const attempts = await this.users.incrementFailedLogins(user._id);
      if (attempts >= MAX_FAILED_LOGINS) {
        await this.users.lock(user._id, new Date(now.getTime() + LOCKOUT_MS));
        logger.warn({ userId: user._id.toString() }, 'Account locked after repeated failed sign-in attempts');
      }
      throw invalidCredentials();
    }
    if (user.status !== 'active') throw suspended();

    await this.users.recordSuccessfulLogin(user._id, now);
    const result = await this.startSession({ ...user, lastLoginAt: now, failedLoginAttempts: 0, lockedUntil: null }, client, now);
    logger.info({ userId: user._id.toString(), role: user.role }, 'User signed in');
    return result;
  }

  /** Rotates a refresh token. Reusing an already-rotated token revokes the whole session. */
  async refresh(refreshToken: string, client: ClientInfo): Promise<AuthResult> {
    const now = this.clock();
    const hash = hashToken(refreshToken);

    const current = await this.sessions.findByRefreshTokenHash(hash);
    if (current) {
      this.assertUsable(current, now);
      const user = await this.loadActiveUser(current, now);
      const nextToken = generateRefreshToken();
      const rotated = await this.sessions.rotate(current._id, hash, hashToken(nextToken), now, {
        userAgent: truncate(client.userAgent, 256),
        ipAddress: client.ipAddress,
      });
      if (rotated) return await this.issue(user, rotated, nextToken);
      // A parallel request rotated it first: continue with the "previous token" rules below.
    }

    const previous = await this.sessions.findByPreviousRefreshTokenHash(hash);
    if (!previous) throw invalidSession();
    this.assertUsable(previous, now);

    const rotatedAgoMs = previous.rotatedAt ? now.getTime() - previous.rotatedAt.getTime() : Number.POSITIVE_INFINITY;
    if (rotatedAgoMs <= REFRESH_REUSE_GRACE_MS) {
      const user = await this.loadActiveUser(previous, now);
      await this.sessions.touch(previous._id, now);
      return this.issue(user, previous, null);
    }

    await this.sessions.revoke(previous._id, 'reuse_detected', now);
    logger.warn(
      { sessionId: previous._id.toString(), userId: previous.userId.toString() },
      'Refresh token reuse detected; session revoked',
    );
    throw invalidSession();
  }

  /** Ends the session identified by a session id (from a valid access token) and/or a refresh token. */
  async logout(input: { sessionId?: string | undefined; refreshToken?: string | undefined }): Promise<void> {
    const now = this.clock();
    if (input.sessionId) {
      await this.sessions.revoke(new Types.ObjectId(input.sessionId), 'logout', now);
    }
    if (input.refreshToken) {
      const hash = hashToken(input.refreshToken);
      const session =
        (await this.sessions.findByRefreshTokenHash(hash)) ?? (await this.sessions.findByPreviousRefreshTokenHash(hash));
      if (session) await this.sessions.revoke(session._id, 'logout', now);
    }
  }

  /** Signs the user out everywhere, including the current session. */
  async logoutAll(principal: AuthPrincipal, actor: ActorContext): Promise<number> {
    const revoked = await this.sessions.revokeAllForUser(new Types.ObjectId(principal.userId), 'logout_all', this.clock());
    await this.audit.record(actor, {
      action: 'user.sessions_revoked',
      entityType: 'user',
      entityId: principal.userId,
      next: { revokedSessions: revoked, reason: 'logout_all' },
    });
    return revoked;
  }

  /**
   * Validates an access token and returns the principal. Role and status are read from the
   * database on every request, so suspensions and role changes apply immediately.
   */
  async authenticate(accessToken: string): Promise<AuthPrincipal> {
    const claims = verifyAccessToken(accessToken);
    const now = this.clock();
    const [session, user] = await Promise.all([this.sessions.findById(claims.sid), this.users.findById(claims.sub)]);
    if (!session || !session.userId.equals(claims.sub) || session.revokedAt || session.expiresAt <= now) {
      throw invalidSession();
    }
    if (!user) throw invalidSession();
    if (user.status !== 'active') throw suspended();
    return {
      userId: user._id.toString(),
      sessionId: session._id.toString(),
      role: user.role,
      name: user.name,
      email: user.email,
    };
  }

  /** Signs a user in who proved who they are another way (registration, Google). */
  async openSession(user: UserRecord, client: ClientInfo): Promise<AuthResult> {
    const now = this.clock();
    await this.users.recordSuccessfulLogin(user._id, now);
    return this.startSession({ ...user, lastLoginAt: now }, client, now);
  }

  private async startSession(user: UserRecord, client: ClientInfo, now: Date): Promise<AuthResult> {
    const refreshToken = generateRefreshToken();
    const session = await this.sessions.create(
      {
        userId: user._id,
        refreshTokenHash: hashToken(refreshToken),
        expiresAt: new Date(now.getTime() + env.SESSION_TTL_DAYS * DAY_MS),
        userAgent: truncate(client.userAgent, 256),
        ipAddress: client.ipAddress,
      },
      now,
    );
    return this.issue(user, session, refreshToken);
  }

  private async issue(user: UserRecord, session: SessionRecord, refreshToken: string | null): Promise<AuthResult> {
    const access = signAccessToken({ sub: user._id.toString(), sid: session._id.toString() });
    return {
      user: await currentUserDto(user),
      session: {
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt.toISOString(),
        refreshToken,
        refreshTokenExpiresAt: session.expiresAt.toISOString(),
      },
    };
  }

  private assertUsable(session: SessionRecord, now: Date): void {
    if (session.revokedAt || session.expiresAt <= now) throw invalidSession();
  }

  private async loadActiveUser(session: SessionRecord, now: Date): Promise<UserRecord> {
    const user = await this.users.findById(session.userId);
    if (!user) {
      await this.sessions.revoke(session._id, 'logout', now);
      throw invalidSession();
    }
    if (user.status !== 'active') {
      await this.sessions.revoke(session._id, 'account_suspended', now);
      throw suspended();
    }
    return user;
  }
}

export const authService = new AuthService();
