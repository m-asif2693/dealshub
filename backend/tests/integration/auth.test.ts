import request from 'supertest';
import { createApp } from '../../src/app';
import { AuditLogModel } from '../../src/modules/audit/audit-log.model';
import { LOCKOUT_MS, MAX_FAILED_LOGINS } from '../../src/modules/auth/auth.service';
import { SessionModel } from '../../src/modules/auth/session.model';
import { hashToken, signAccessToken } from '../../src/modules/auth/token.service';
import { UserModel } from '../../src/modules/users/user.model';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { createTestUser, signIn, signInAs, TEST_PASSWORD } from '../helpers/auth';

const relaxedLimits = { windowMs: 60_000, loginPerIp: 10_000, loginPerEmail: 10_000, refreshPerIp: 10_000 };
const app = createApp({ authRateLimit: relaxedLimits });
const INTERNAL_KEY = process.env.INTERNAL_API_KEY!;

beforeAll(connectTestDatabase);
beforeEach(clearTestDatabase);
afterAll(disconnectTestDatabase);

describe('POST /api/v1/auth/login', () => {
  it('signs in with email + password and returns the user and session tokens', async () => {
    const { user } = await createTestUser({ role: 'admin', email: 'Admin@Example.test' });
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: '  ADMIN@example.TEST ', password: TEST_PASSWORD })
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data.user).toEqual({
      id: user._id.toString(),
      name: user.name,
      email: 'admin@example.test',
      role: 'admin',
      permissions: expect.arrayContaining(['admin:access', 'retailers:write', 'stores:write']),
      lastLoginAt: expect.any(String),
      location: null,
      emailVerified: false,
      hasPassword: true,
      googleLinked: false,
      createdAt: expect.any(String),
    });
    expect(res.body.data.session).toEqual({
      accessToken: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/),
      accessTokenExpiresAt: expect.any(String),
      refreshToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      refreshTokenExpiresAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const session = await SessionModel.findOne({ userId: user._id }).lean();
    expect(session?.refreshTokenHash).toBe(hashToken(res.body.data.session.refreshToken));
    expect(JSON.stringify(session)).not.toContain(res.body.data.session.refreshToken);
  });

  it('gives the same answer for an unknown email and a wrong password', async () => {
    await createTestUser({ email: 'known@example.test' });
    const unknown = await request(app).post('/api/v1/auth/login').send({ email: 'nobody@example.test', password: 'whatever-it-is' }).expect(401);
    const wrong = await request(app).post('/api/v1/auth/login').send({ email: 'known@example.test', password: 'whatever-it-is' }).expect(401);
    expect(unknown.body.error).toEqual(expect.objectContaining({ code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' }));
    expect(wrong.body.error.code).toBe(unknown.body.error.code);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('validates the request body', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'not-an-email', password: '' }).expect(400);
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(['body.email', 'body.password']);
    await request(app).post('/api/v1/auth/login').send({ email: { $ne: null }, password: 'x' }).expect(400);
  });

  it('refuses suspended accounts after a correct password only', async () => {
    const { user } = await createTestUser({ status: 'suspended' });
    await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'wrong-password-here' }).expect(401);
    const res = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it(`locks the account for ${LOCKOUT_MS / 60000} minutes after ${MAX_FAILED_LOGINS} consecutive failures`, async () => {
    const { user } = await createTestUser();
    for (let attempt = 0; attempt < MAX_FAILED_LOGINS; attempt += 1) {
      await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'wrong-password-here' }).expect(401);
    }
    const locked = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(429);
    expect(locked.body.error.code).toBe('RATE_LIMITED');
    const stored = await UserModel.findById(user._id).lean();
    expect(stored?.lockedUntil?.getTime()).toBeGreaterThan(Date.now());

    await UserModel.updateOne({ _id: user._id }, { lockedUntil: new Date(Date.now() - 1000) });
    await request(app).post('/api/v1/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
    expect((await UserModel.findById(user._id).lean())?.failedLoginAttempts).toBe(0);
  });
});

describe('sign-in rate limits', () => {
  // A fresh app (and therefore fresh in-memory counters) per test.
  const createStrictApp = () => createApp({ authRateLimit: { windowMs: 60_000, loginPerIp: 3, loginPerEmail: 2, refreshPerIp: 100 } });

  it('limits failed attempts per email address, whether or not it exists', async () => {
    const strictApp = createStrictApp();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await request(strictApp).post('/api/v1/auth/login').send({ email: 'ghost@example.test', password: 'nope-nope-nope' }).expect(401);
    }
    const limited = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@example.test', password: 'nope-nope-nope' })
      .expect(429);
    expect(limited.body.error).toEqual(expect.objectContaining({ code: 'RATE_LIMITED' }));
  });

  it('keys per-IP limits on the visitor IP forwarded by the web server, and only trusts it with the internal key', async () => {
    const strictApp = createStrictApp();
    const attempt = (email: string, headers: Record<string, string>) =>
      request(strictApp).post('/api/v1/auth/login').set(headers).send({ email, password: 'nope-nope-nope' });

    const visitorA = { 'x-internal-api-key': INTERNAL_KEY, 'x-dealshub-client-ip': '203.0.113.10' };
    const visitorB = { 'x-internal-api-key': INTERNAL_KEY, 'x-dealshub-client-ip': '203.0.113.20' };
    for (const email of ['a1@example.test', 'a2@example.test', 'a3@example.test']) {
      expect((await attempt(email, visitorA)).status).toBe(401);
    }
    expect((await attempt('a4@example.test', visitorA)).status).toBe(429);
    expect((await attempt('b1@example.test', visitorB)).status).toBe(401);

    // Without the internal key the header is ignored and the socket address is used.
    const spoofer = { 'x-dealshub-client-ip': '198.51.100.99' };
    for (const email of ['c1@example.test', 'c2@example.test', 'c3@example.test']) {
      expect((await attempt(email, spoofer)).status).toBe(401);
    }
    expect((await attempt('c4@example.test', { 'x-dealshub-client-ip': '198.51.100.100' })).status).toBe(429);
  });
});

describe('POST /api/v1/auth/refresh', () => {
  it('rotates the refresh token and issues a new access token', async () => {
    const { user, password } = await createTestUser({ role: 'admin' });
    const first = await signIn(app, user.email, password);
    const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(200);
    const second = res.body.data.session;
    expect(second.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${second.accessToken}`).expect(200);
  });

  it('treats a parallel refresh within the grace period as the same browser (no new refresh token)', async () => {
    const { user, password } = await createTestUser();
    const { refreshToken } = await signIn(app, user.email, password);
    const [a, b] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').send({ refreshToken }),
      request(app).post('/api/v1/auth/refresh').send({ refreshToken }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const tokens = [a.body.data.session.refreshToken, b.body.data.session.refreshToken];
    expect(tokens.filter((token) => token === null)).toHaveLength(1);
    // The session survives and the rotated token keeps working.
    const rotated = tokens.find((token) => token !== null);
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rotated }).expect(200);
  });

  it('revokes the whole session when an old refresh token is replayed later', async () => {
    const { user, password } = await createTestUser();
    const { refreshToken: stolen } = await signIn(app, user.email, password);
    const rotated = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: stolen }).expect(200);
    const legitimateAccess = rotated.body.data.session.accessToken;
    await SessionModel.updateOne({ userId: user._id }, { rotatedAt: new Date(Date.now() - 60_000) });

    const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: stolen }).expect(401);
    expect(replay.body.error.code).toBe('INVALID_SESSION');
    expect((await SessionModel.findOne({ userId: user._id }).lean())?.revokedReason).toBe('reuse_detected');
    // Everything issued in that session stops working immediately.
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rotated.body.data.session.refreshToken }).expect(401);
    const me = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${legitimateAccess}`).expect(401);
    expect(me.body.error.code).toBe('INVALID_SESSION');
  });

  it('rejects unknown, expired and malformed refresh tokens', async () => {
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: 'A'.repeat(43) }).expect(401);
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: 'not valid!' }).expect(400);

    const { user, password } = await createTestUser();
    const { refreshToken } = await signIn(app, user.email, password);
    await SessionModel.updateOne({ userId: user._id }, { expiresAt: new Date(Date.now() - 1000) });
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken }).expect(401);
  });

  it('ends the session when the account was suspended', async () => {
    const { user, password } = await createTestUser();
    const { refreshToken } = await signIn(app, user.email, password);
    await UserModel.updateOne({ _id: user._id }, { status: 'suspended' });
    const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken }).expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    expect((await SessionModel.findOne({ userId: user._id }).lean())?.revokedReason).toBe('account_suspended');
  });
});

describe('authenticated requests', () => {
  it('requires a Bearer access token', async () => {
    const missing = await request(app).get('/api/v1/users/me').expect(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');
    await request(app).get('/api/v1/users/me').set('Authorization', 'Bearer not-a-jwt').expect(401);
    await request(app).get('/api/v1/users/me').set('Authorization', 'Basic dXNlcjpwYXNz').expect(401);
  });

  it('returns TOKEN_EXPIRED for an expired access token', async () => {
    const { user } = await signInAs(app, 'admin');
    const session = await SessionModel.findOne({ userId: user._id }).lean();
    const { token } = signAccessToken({ sub: user._id.toString(), sid: session!._id.toString() }, -60);
    const res = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${token}`).expect(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('applies suspensions immediately, even to unexpired access tokens', async () => {
    const admin = await signInAs(app, 'admin');
    await UserModel.updateOne({ _id: admin.user._id }, { status: 'suspended' });
    const res = await request(app).get('/api/v1/users/me').set('Authorization', admin.auth).expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('reads the role from the database, not from the token', async () => {
    const admin = await signInAs(app, 'admin');
    await UserModel.updateOne({ _id: admin.user._id }, { role: 'user' });
    const me = await request(app).get('/api/v1/users/me').set('Authorization', admin.auth).expect(200);
    expect(me.body.data).toMatchObject({ role: 'user', permissions: [] });
    await request(app).get('/api/v1/admin/overview').set('Authorization', admin.auth).expect(403);
  });
});

describe('sign-out', () => {
  it('logout revokes the current session immediately (access and refresh tokens)', async () => {
    const admin = await signInAs(app, 'admin');
    await request(app).post('/api/v1/auth/logout').set('Authorization', admin.auth).send({ refreshToken: admin.refreshToken }).expect(200);
    await request(app).get('/api/v1/users/me').set('Authorization', admin.auth).expect(401);
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: admin.refreshToken }).expect(401);
  });

  it('logout works with only a refresh token and is idempotent', async () => {
    const admin = await signInAs(app, 'admin');
    await request(app).post('/api/v1/auth/logout').send({ refreshToken: admin.refreshToken }).expect(200);
    await request(app).post('/api/v1/auth/logout').send({ refreshToken: admin.refreshToken }).expect(200);
    await request(app).post('/api/v1/auth/logout').expect(200);
    await request(app).get('/api/v1/users/me').set('Authorization', admin.auth).expect(401);
  });

  it('logout-all ends every session of the user and is audited', async () => {
    const { user, password } = await createTestUser({ role: 'admin' });
    const first = await signIn(app, user.email, password);
    const second = await signIn(app, user.email, password);
    const res = await request(app).post('/api/v1/auth/logout-all').set('Authorization', `Bearer ${second.accessToken}`).expect(200);
    expect(res.body.data).toEqual({ revokedSessions: 2 });
    await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${first.accessToken}`).expect(401);
    expect(await AuditLogModel.countDocuments({ action: 'user.sessions_revoked', entityId: user._id })).toBe(1);
  });
});

describe('PUT /api/v1/users/me/password', () => {
  it('changes the password, keeps the current session and signs out the others', async () => {
    const { user, password } = await createTestUser({ role: 'admin' });
    const other = await signIn(app, user.email, password);
    const current = await signIn(app, user.email, password);

    const res = await request(app)
      .put('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${current.accessToken}`)
      .send({ currentPassword: password, newPassword: 'a-brand-new-long-passphrase' })
      .expect(200);
    expect(res.body.data).toEqual({ otherSessionsRevoked: 1 });

    await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${current.accessToken}`).expect(200);
    await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${other.accessToken}`).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: user.email, password }).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'a-brand-new-long-passphrase' }).expect(200);

    const audit = await AuditLogModel.findOne({ action: 'user.password_changed' }).lean();
    expect(audit?.newValue).toMatchObject({ otherSessionsRevoked: 1 });
    expect(JSON.stringify(audit)).not.toContain('a-brand-new-long-passphrase');
  });

  it('requires the current password and enforces the password policy', async () => {
    const admin = await signInAs(app, 'admin');
    const wrong = await request(app)
      .put('/api/v1/users/me/password')
      .set('Authorization', admin.auth)
      .send({ currentPassword: 'not-my-password', newPassword: 'a-brand-new-long-passphrase' })
      .expect(400);
    expect(wrong.body.error.details).toEqual([expect.objectContaining({ path: 'body.currentPassword' })]);

    const weak = await request(app)
      .put('/api/v1/users/me/password')
      .set('Authorization', admin.auth)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'short' })
      .expect(400);
    expect(weak.body.error.details[0]).toEqual(expect.objectContaining({ path: 'body.newPassword' }));
  });
});
