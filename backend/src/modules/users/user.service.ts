import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { checkPasswordPolicy, hashPassword, verifyPassword } from '../auth/password.service';
import { type SessionRepository, sessionRepository } from '../auth/session.repository';
import { type CurrentUserDto, currentUserDto } from './user.dto';
import type { UserRecord, UserRole } from './user.model';
import { type UserRepository, userRepository } from './user.repository';

export interface StaffUserInput {
  name: string;
  email: string;
  role: UserRole;
  password: string;
}

function auditSnapshot(user: UserRecord): Record<string, unknown> {
  return { name: user.name, email: user.email, role: user.role, status: user.status };
}

export class UserService {
  constructor(
    private readonly users: UserRepository = userRepository,
    private readonly sessions: SessionRepository = sessionRepository,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async getCurrentUser(principal: AuthPrincipal): Promise<CurrentUserDto> {
    const user = await this.users.findById(principal.userId);
    if (!user) throw AppError.unauthorized();
    return currentUserDto(user);
  }

  /** Changes the signed-in user's password and signs out their other sessions. */
  async changePassword(
    principal: AuthPrincipal,
    input: { currentPassword: string; newPassword: string },
    actor: ActorContext,
  ): Promise<{ otherSessionsRevoked: number }> {
    const user = await this.users.findByIdWithPassword(principal.userId);
    if (!user?.passwordHash || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw AppError.invalidField('body.currentPassword', 'Your current password is incorrect');
    }
    this.assertPasswordPolicy(input.newPassword, user.email, 'body.newPassword');
    if (input.newPassword === input.currentPassword) {
      throw AppError.invalidField('body.newPassword', 'Choose a password that is different from your current one');
    }

    const now = this.clock();
    await this.users.updateById(user._id, { passwordHash: await hashPassword(input.newPassword), passwordChangedAt: now });
    const otherSessionsRevoked = await this.sessions.revokeAllForUser(
      user._id,
      'password_changed',
      now,
      new Types.ObjectId(principal.sessionId),
    );
    await this.audit.record(actor, {
      action: 'user.password_changed',
      entityType: 'user',
      entityId: user._id,
      next: { passwordChangedAt: now.toISOString(), otherSessionsRevoked },
    });
    return { otherSessionsRevoked };
  }

  /** Creates a staff account (used by `npm run admin:create`). */
  async createStaffUser(input: StaffUserInput, actor: ActorContext): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    this.assertPasswordPolicy(input.password, email, 'password');
    if (await this.users.findByEmail(email)) {
      throw AppError.conflict(`A user with the email ${email} already exists`);
    }
    const user = await this.users.create({
      name: input.name.trim(),
      email,
      role: input.role,
      passwordHash: await hashPassword(input.password),
    });
    await this.audit.record(actor, { action: 'user.created', entityType: 'user', entityId: user._id, next: auditSnapshot(user) });
    return user;
  }

  /** Updates an existing account's name, role and password, and signs it out everywhere. */
  async updateStaffUser(input: StaffUserInput, actor: ActorContext): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.users.findByEmail(email);
    if (!existing) throw AppError.notFound(`No user with the email ${email}`);
    this.assertPasswordPolicy(input.password, email, 'password');

    const now = this.clock();
    const updated = await this.users.updateById(existing._id, {
      name: input.name.trim(),
      role: input.role,
      status: 'active',
      passwordHash: await hashPassword(input.password),
      passwordChangedAt: now,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    if (!updated) throw AppError.notFound(`No user with the email ${email}`);
    await this.sessions.revokeAllForUser(existing._id, 'password_changed', now);
    await this.audit.record(actor, {
      action: 'user.updated',
      entityType: 'user',
      entityId: existing._id,
      previous: auditSnapshot(existing),
      next: auditSnapshot(updated),
    });
    await this.audit.record(actor, {
      action: 'user.password_changed',
      entityType: 'user',
      entityId: existing._id,
      next: { passwordChangedAt: now.toISOString() },
    });
    return updated;
  }

  /** Resets a password from the command line (there is no email-based reset until Phase 7). */
  async setPassword(email: string, password: string, actor: ActorContext): Promise<UserRecord> {
    const normalized = email.trim().toLowerCase();
    const existing = await this.users.findByEmail(normalized);
    if (!existing) throw AppError.notFound(`No user with the email ${normalized}`);
    this.assertPasswordPolicy(password, normalized, 'password');

    const now = this.clock();
    const updated = await this.users.updateById(existing._id, {
      passwordHash: await hashPassword(password),
      passwordChangedAt: now,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    if (!updated) throw AppError.notFound(`No user with the email ${normalized}`);
    const revoked = await this.sessions.revokeAllForUser(existing._id, 'password_changed', now);
    await this.audit.record(actor, {
      action: 'user.password_changed',
      entityType: 'user',
      entityId: existing._id,
      next: { passwordChangedAt: now.toISOString(), otherSessionsRevoked: revoked },
    });
    return updated;
  }

  private assertPasswordPolicy(password: string, email: string, path: string): void {
    const problems = checkPasswordPolicy(password, { email });
    if (problems.length > 0) {
      throw AppError.validation(
        problems.map((message) => ({ path, message })),
        problems[0],
      );
    }
  }
}

export const userService = new UserService();
