import { createHash, randomBytes } from 'node:crypto';
import { trusted, Types } from 'mongoose';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError, ErrorCodes } from '../../utils/app-error';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type AuthService, authService } from '../auth/auth.service';
import type { AuthResult, ClientInfo, AuthPrincipal } from '../auth/auth.types';
import { checkPasswordPolicy, hashPassword, verifyPassword } from '../auth/password.service';
import { SessionModel } from '../auth/session.model';
import { type SessionRepository, sessionRepository } from '../auth/session.repository';
import { FavoriteModel } from '../favorites/favorite.model';
import type { LocationContext } from '../locations/location.types';
import { getMailer, type Mailer } from '../mail/mailer';
import { PriceAlertModel, PriceTrackingModel } from '../price-tracking/price-tracking.model';
import { ShoppingListModel } from '../shopping-lists/shopping-list.model';
import { type CurrentUserDto, currentUserDto } from '../users/user.dto';
import type { UserLocation, UserRecord } from '../users/user.model';
import { type UserRepository, userRepository } from '../users/user.repository';
import { type GoogleClient, getGoogleClient } from './google-client';
import { PasswordResetModel, type PasswordResetRecord } from './password-reset.model';

export interface RegistrationInput {
  name: string;
  email: string;
  password: string;
  location: LocationContext;
}

/** At most this many reset emails per account per hour (in addition to the per-IP and per-email limits). */
const MAX_RESETS_PER_HOUR = 3;

function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toUserLocation(location: LocationContext): UserLocation {
  return {
    countryId: new Types.ObjectId(location.country.id),
    regionId: new Types.ObjectId(location.region.id),
    cityId: new Types.ObjectId(location.city.id),
    postalCode: location.postalCode,
  };
}

function isStaff(user: Pick<UserRecord, 'role'>): boolean {
  return user.role !== 'user';
}

/**
 * Shopper accounts (spec 20): registration, password reset by email, Google sign-in, profile and
 * account deletion. Sessions use the Phase 2 security (argon2id, rotating refresh tokens).
 */
export class AccountService {
  constructor(
    private readonly users: UserRepository = userRepository,
    private readonly sessions: SessionRepository = sessionRepository,
    private readonly auth: AuthService = authService,
    private readonly audit: AuditService = auditService,
    private readonly mailer: () => Mailer = getMailer,
    private readonly google: () => GoogleClient = getGoogleClient,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** What the sign-in page may offer. */
  options(): { googleEnabled: boolean; passwordResetEnabled: boolean } {
    return { googleEnabled: this.google().enabled, passwordResetEnabled: this.mailer().enabled };
  }

  // ================================================================ registration

  async register(input: RegistrationInput, client: ClientInfo): Promise<AuthResult> {
    const email = input.email.trim().toLowerCase();
    this.assertPasswordPolicy(input.password, email, 'body.password');
    if (await this.users.findByEmail(email)) {
      throw new AppError(409, ErrorCodes.EMAIL_TAKEN, 'An account with this email already exists. Sign in, or reset your password.');
    }
    let user: UserRecord;
    try {
      user = await this.users.create({
        name: input.name.trim(),
        email,
        role: 'user',
        passwordHash: await hashPassword(input.password),
        location: toUserLocation(input.location),
      });
    } catch (error) {
      if ((error as { code?: unknown }).code === 11000) {
        throw new AppError(409, ErrorCodes.EMAIL_TAKEN, 'An account with this email already exists. Sign in, or reset your password.');
      }
      throw error;
    }
    logger.info({ userId: user._id.toString() }, 'Shopper account created');
    return this.auth.openSession(user, client);
  }

  // ================================================================ password reset

  /**
   * Emails a single-use reset link when the address belongs to an active account. The answer is
   * the same either way, so it reveals nothing about which addresses are registered.
   */
  async requestPasswordReset(email: string, client: ClientInfo): Promise<void> {
    const mailer = this.mailer();
    if (!mailer.enabled) throw new AppError(503, ErrorCodes.SERVICE_UNAVAILABLE, 'Password reset by email is not available right now');
    const user = await this.users.findByEmail(email);
    if (!user || user.status !== 'active') return;
    const now = this.clock();
    const recent = await PasswordResetModel.countDocuments({ userId: user._id, createdAt: trusted({ $gte: new Date(now.getTime() - 3_600_000) }) }).exec();
    if (recent >= MAX_RESETS_PER_HOUR) {
      logger.warn({ userId: user._id.toString() }, 'Password reset email not sent: hourly limit reached');
      return;
    }
    // Only the newest link works.
    await PasswordResetModel.updateMany({ userId: user._id, usedAt: null }, { $set: { usedAt: now } }).exec();
    const token = randomBytes(32).toString('base64url');
    await PasswordResetModel.create({
      userId: user._id,
      tokenHash: hashResetToken(token),
      expiresAt: new Date(now.getTime() + env.PASSWORD_RESET_TTL_MINUTES * 60_000),
      usedAt: null,
      requestedIp: client.ipAddress,
      createdAt: now,
    });
    const link = `${env.FRONTEND_URL.replace(/\/+$/, '')}/reset-password?token=${token}`;
    try {
      await mailer.send({
        kind: 'password_reset',
        to: user.email,
        subject: 'Reset your DealsHub password',
        text: [
          `Hello ${user.name},`,
          '',
          'Someone (hopefully you) asked to reset the password of your DealsHub account.',
          `Open this link within ${env.PASSWORD_RESET_TTL_MINUTES} minutes to choose a new password:`,
          '',
          link,
          '',
          'If you did not ask for this, you can ignore this email: your password stays the same.',
        ].join('\n'),
      });
    } catch (error) {
      logger.error({ err: error, userId: user._id.toString() }, 'Password reset email could not be sent');
      throw new AppError(503, ErrorCodes.SERVICE_UNAVAILABLE, 'The email could not be sent. Please try again later.');
    }
  }

  /** Sets a new password with a reset link; every session of the account ends. */
  async resetPassword(token: string, newPassword: string, actor: ActorContext): Promise<void> {
    const now = this.clock();
    const record = await PasswordResetModel.findOne({ tokenHash: hashResetToken(token) }).lean<PasswordResetRecord>().exec();
    const invalid = () => new AppError(400, ErrorCodes.INVALID_RESET_TOKEN, 'This reset link is invalid or has expired. Ask for a new one.');
    if (!record || record.usedAt || record.expiresAt <= now) throw invalid();
    const user = await this.users.findById(record.userId);
    if (!user || user.status !== 'active') throw invalid();
    this.assertPasswordPolicy(newPassword, user.email, 'body.newPassword');
    // Single use, even with two requests at once.
    const claimed = await PasswordResetModel.updateOne({ _id: record._id, usedAt: null }, { $set: { usedAt: now } }).exec();
    if (claimed.modifiedCount !== 1) throw invalid();
    await this.users.updateById(user._id, { passwordHash: await hashPassword(newPassword), passwordChangedAt: now, failedLoginAttempts: 0, lockedUntil: null });
    const revoked = await this.sessions.revokeAllForUser(user._id, 'password_changed', now);
    await this.audit.record(
      { ...actor, userId: user._id.toString(), role: user.role },
      { action: 'user.password_changed', entityType: 'user', entityId: user._id, next: { passwordChangedAt: now.toISOString(), via: 'reset_link', otherSessionsRevoked: revoked } },
    );
  }

  // ================================================================ Google sign-in

  authorizationUrl(input: { state: string; codeChallenge: string; nonce: string }): string {
    return this.google().authorizationUrl(input);
  }

  /**
   * Signs in with Google: an account already linked to this Google account, else a shopper account
   * with the same (Google-verified) email, which is linked, else a new shopper account. Staff
   * accounts always sign in with their password.
   */
  async signInWithGoogle(input: { code: string; codeVerifier: string; nonce: string }, client: ClientInfo): Promise<AuthResult & { created: boolean }> {
    const identity = await this.google().identify(input);
    const now = this.clock();
    const staffRefused = () => AppError.forbidden('Staff accounts sign in with their email and password.');

    const linked = await this.users.findByGoogleSubject(identity.subject);
    if (linked) {
      if (isStaff(linked)) throw staffRefused();
      if (linked.status !== 'active') throw new AppError(403, ErrorCodes.ACCOUNT_SUSPENDED, 'This account is suspended. Contact an administrator.');
      return { ...(await this.auth.openSession(linked, client)), created: false };
    }
    const byEmail = await this.users.findByEmail(identity.email);
    if (byEmail) {
      if (isStaff(byEmail)) throw staffRefused();
      if (byEmail.status !== 'active') throw new AppError(403, ErrorCodes.ACCOUNT_SUSPENDED, 'This account is suspended. Contact an administrator.');
      const updated = await this.users.updateById(byEmail._id, { googleSubject: identity.subject, emailVerifiedAt: byEmail.emailVerifiedAt ?? now });
      return { ...(await this.auth.openSession(updated ?? byEmail, client)), created: false };
    }
    const user = await this.users.create({
      name: identity.name ?? identity.email.split('@')[0]!.slice(0, 100),
      email: identity.email,
      role: 'user',
      passwordHash: null,
      googleSubject: identity.subject,
      emailVerifiedAt: now,
    });
    logger.info({ userId: user._id.toString() }, 'Shopper account created with Google');
    return { ...(await this.auth.openSession(user, client)), created: true };
  }

  // ================================================================ profile

  async updateProfile(principal: AuthPrincipal, input: { name?: string | undefined; location?: LocationContext | null | undefined }): Promise<CurrentUserDto> {
    const set: Partial<UserRecord> = {};
    if (input.name !== undefined) set.name = input.name.trim();
    if (input.location !== undefined) set.location = input.location ? toUserLocation(input.location) : null;
    const updated = await this.users.updateById(principal.userId, set);
    if (!updated) throw AppError.unauthorized();
    return currentUserDto(updated);
  }

  /** Changing the sign-in email needs the current password. */
  async changeEmail(principal: AuthPrincipal, input: { email: string; currentPassword: string }): Promise<CurrentUserDto> {
    const user = await this.users.findByIdWithPassword(principal.userId);
    if (!user) throw AppError.unauthorized();
    if (!user.passwordHash) throw AppError.invalidField('body.currentPassword', 'Set a password first (use "Forgot password") to change your email');
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) throw AppError.invalidField('body.currentPassword', 'Your current password is incorrect');
    const email = input.email.trim().toLowerCase();
    if (email === user.email) return currentUserDto(user);
    const taken = await this.users.findByEmail(email);
    if (taken) throw AppError.invalidField('body.email', 'Another account uses this email address');
    const updated = await this.users.updateById(user._id, { email, emailVerifiedAt: null });
    if (!updated) throw AppError.unauthorized();
    return currentUserDto(updated);
  }

  /**
   * Deletes a shopper account and everything that belongs to it (favourites, price tracking and
   * alerts, shopping lists, sessions, reset links). Staff accounts are managed by super admins.
   */
  async deleteAccount(principal: AuthPrincipal, input: { currentPassword?: string | undefined; confirm?: string | undefined }): Promise<void> {
    const user = await this.users.findByIdWithPassword(principal.userId);
    if (!user) throw AppError.unauthorized();
    if (isStaff(user)) throw AppError.forbidden('Staff accounts are removed by a super admin.');
    if (user.passwordHash) {
      if (!input.currentPassword || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
        throw AppError.invalidField('body.currentPassword', 'Your current password is incorrect');
      }
    } else if (input.confirm !== 'DELETE') {
      throw AppError.invalidField('body.confirm', 'Type DELETE to confirm');
    }
    const userId = user._id;
    await Promise.all([
      FavoriteModel.deleteMany({ userId }).exec(),
      PriceTrackingModel.deleteMany({ userId }).exec(),
      PriceAlertModel.deleteMany({ userId }).exec(),
      ShoppingListModel.deleteMany({ userId }).exec(),
      PasswordResetModel.deleteMany({ userId }).exec(),
      SessionModel.deleteMany({ userId }).exec(),
    ]);
    await this.users.deleteById(userId);
    logger.info({ userId: userId.toString() }, 'Shopper account deleted at the user\'s request');
  }

  private assertPasswordPolicy(password: string, email: string, path: string): void {
    const problems = checkPasswordPolicy(password, { email });
    if (problems.length > 0) throw AppError.validation(problems.map((message) => ({ path, message })), problems[0]);
  }
}

export const accountService = new AccountService();
