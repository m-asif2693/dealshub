import type { Express } from 'express';
import request from 'supertest';
import { hashPassword } from '../../src/modules/auth/password.service';
import { UserModel, type UserRecord, type UserRole, type UserStatus } from '../../src/modules/users/user.model';

export const TEST_PASSWORD = 'correct-horse-battery-staple';

let cachedHash: Promise<string> | null = null;
let counter = 0;

export interface TestUserOptions {
  role?: UserRole;
  email?: string;
  name?: string;
  password?: string;
  status?: UserStatus;
}

/** Inserts a user directly (fast path for tests; the API has no public registration yet). */
export async function createTestUser(options: TestUserOptions = {}): Promise<{ user: UserRecord; password: string }> {
  counter += 1;
  const role = options.role ?? 'user';
  const password = options.password ?? TEST_PASSWORD;
  if (password === TEST_PASSWORD) cachedHash ??= hashPassword(TEST_PASSWORD);
  const passwordHash = password === TEST_PASSWORD ? await cachedHash! : await hashPassword(password);
  const created = await UserModel.create({
    name: options.name ?? `Test ${role} ${counter}`,
    email: options.email ?? `${role.replace('_', '-')}-${counter}@example.test`,
    passwordHash,
    role,
    status: options.status ?? 'active',
  });
  return { user: created.toObject<UserRecord>(), password };
}

export interface SignedIn {
  user: UserRecord;
  accessToken: string;
  refreshToken: string;
  /** Ready-made `Authorization` header value. */
  auth: string;
}

export async function signIn(app: Express, email: string, password: string): Promise<{ accessToken: string; refreshToken: string }> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Sign-in failed (${res.status}): ${JSON.stringify(res.body)}`);
  return { accessToken: res.body.data.session.accessToken, refreshToken: res.body.data.session.refreshToken };
}

/** Creates a user with the role and signs them in through the API. */
export async function signInAs(app: Express, role: UserRole, options: Omit<TestUserOptions, 'role'> = {}): Promise<SignedIn> {
  const { user, password } = await createTestUser({ ...options, role });
  const tokens = await signIn(app, user.email, password);
  return { user, ...tokens, auth: `Bearer ${tokens.accessToken}` };
}
