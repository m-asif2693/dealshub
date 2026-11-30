import request from 'supertest';
import { createApp } from '../../src/app';
import { seedCategories } from '../../src/database/seeds/seed-categories';
import { seedLocations } from '../../src/database/seeds/seed-locations';
import { PasswordResetModel } from '../../src/modules/accounts/password-reset.model';
import { type GoogleClient, type GoogleIdentity, setGoogleClient } from '../../src/modules/accounts/google-client';
import { SessionModel } from '../../src/modules/auth/session.model';
import { FavoriteModel } from '../../src/modules/favorites/favorite.model';
import { locationDirectory } from '../../src/modules/locations/location-directory';
import { MemoryMailer, setMailer } from '../../src/modules/mail/mailer';
import { ShoppingListModel } from '../../src/modules/shopping-lists/shopping-list.model';
import { UserModel } from '../../src/modules/users/user.model';
import { signInAs } from '../helpers/auth';
import { clearTestDatabase, connectTestDatabase, disconnectTestDatabase } from '../helpers/database';
import { dealWorld } from '../helpers/deals';

const relaxed = { windowMs: 60_000, loginPerIp: 1000, loginPerEmail: 1000, refreshPerIp: 1000, accountPerIp: 1000, resetPerEmail: 1000 };
const app = createApp({ authRateLimit: relaxed });
const TORONTO = { country: 'ca', region: 'ontario', city: 'toronto' };
const PASSWORD = 'a-long-shopper-passphrase';
let mailer: MemoryMailer;

beforeAll(connectTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  await seedLocations();
  await seedCategories();
  locationDirectory.invalidate();
  mailer = new MemoryMailer();
  setMailer(mailer);
  setGoogleClient(null);
});
afterAll(async () => {
  setMailer(null);
  setGoogleClient(null);
  await disconnectTestDatabase();
});

let counter = 0;
function register(overrides: Record<string, unknown> = {}) {
  counter += 1;
  return request(app)
    .post('/api/v1/auth/register')
    .send({ name: 'Sam Shopper', email: `sam${counter}@example.test`, password: PASSWORD, location: { ...TORONTO, postalCode: 'm5v 2t6' }, ...overrides });
}

const bearer = (res: request.Response) => `Bearer ${res.body.data.session.accessToken as string}`;

describe('registration', () => {
  it('creates a shopper account with a preferred location and signs in', async () => {
    const res = await register({ email: 'Sam.Shopper@Example.TEST' }).expect(201);
    expect(res.body.data.user).toMatchObject({
      name: 'Sam Shopper',
      email: 'sam.shopper@example.test',
      role: 'user',
      permissions: [],
      emailVerified: false,
      hasPassword: true,
      googleLinked: false,
      location: { country: { slug: 'ca', currencyCode: 'CAD' }, region: { slug: 'ontario' }, city: { slug: 'toronto', name: 'Toronto' }, postalCode: 'M5V 2T6', path: '/ca/ontario/toronto' },
    });
    expect(res.body.data.session).toMatchObject({ accessToken: expect.any(String), refreshToken: expect.any(String) });
    const me = await request(app).get('/api/v1/users/me').set('Authorization', bearer(res)).expect(200);
    expect(me.body.data.location.city.slug).toBe('toronto');
    // A shopper never reaches the admin API.
    await request(app).get('/api/v1/admin/overview').set('Authorization', bearer(res)).expect(403);
  });

  it('refuses a taken email, a weak password and an unavailable location', async () => {
    await register({ email: 'taken@example.test' }).expect(201);
    expect((await register({ email: 'TAKEN@example.test' }).expect(409)).body.error.code).toBe('EMAIL_TAKEN');
    expect((await register({ password: 'short' }).expect(400)).body.error.details[0].path).toBe('body.password');
    await register({ location: { country: 'ca', region: 'ontario', city: 'atlantis' } }).expect(404);
    expect((await register({ location: { ...TORONTO, postalCode: 'H2X 1Y4' } }).expect(400)).body.error.code).toBe('POSTAL_CODE_OUTSIDE_CITY');
    await register({ role: 'admin' }).expect(400);
  });

  it('limits registrations per IP', async () => {
    const strict = createApp({ authRateLimit: { ...relaxed, accountPerIp: 2 } });
    for (let i = 0; i < 2; i += 1) {
      await request(strict).post('/api/v1/auth/register').send({ name: 'A', email: `limit${i}@example.test`, password: PASSWORD, location: TORONTO }).expect(201);
    }
    const res = await request(strict).post('/api/v1/auth/register').send({ name: 'A', email: 'limit9@example.test', password: PASSWORD, location: TORONTO }).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('profile', () => {
  it('updates the name and location, and clears the location', async () => {
    const auth = bearer(await register().expect(201));
    const updated = await request(app).patch('/api/v1/users/me').set('Authorization', auth).send({ name: 'Sam S.', location: { ...TORONTO } }).expect(200);
    expect(updated.body.data).toMatchObject({ name: 'Sam S.', location: { postalCode: null } });
    const cleared = await request(app).patch('/api/v1/users/me').set('Authorization', auth).send({ location: null }).expect(200);
    expect(cleared.body.data.location).toBeNull();
    await request(app).patch('/api/v1/users/me').set('Authorization', auth).send({ role: 'super_admin' }).expect(400);
  });

  it('changes the email with the current password only', async () => {
    const auth = bearer(await register({ email: 'old@example.test' }).expect(201));
    await register({ email: 'other@example.test' }).expect(201);
    await request(app).put('/api/v1/users/me/email').set('Authorization', auth).send({ email: 'new@example.test', currentPassword: 'wrong-password-here' }).expect(400);
    const taken = await request(app).put('/api/v1/users/me/email').set('Authorization', auth).send({ email: 'other@example.test', currentPassword: PASSWORD }).expect(400);
    expect(taken.body.error.details[0].path).toBe('body.email');
    const res = await request(app).put('/api/v1/users/me/email').set('Authorization', auth).send({ email: 'new@example.test', currentPassword: PASSWORD }).expect(200);
    expect(res.body.data.email).toBe('new@example.test');
    await request(app).post('/api/v1/auth/login').send({ email: 'new@example.test', password: PASSWORD }).expect(200);
  });
});

describe('password reset', () => {
  async function requestReset(email: string) {
    await request(app).post('/api/v1/auth/password-reset/request').send({ email }).expect(202);
    const message = mailer.sent.at(-1);
    return message ? new URL(/https?:\/\/\S+/.exec(message.text)![0]).searchParams.get('token')! : null;
  }

  it('emails a single-use link that sets a new password and ends every session', async () => {
    const registered = await register({ email: 'forgetful@example.test' }).expect(201);
    const token = await requestReset('Forgetful@Example.test');
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ kind: 'password_reset', to: 'forgetful@example.test', subject: 'Reset your DealsHub password' });
    expect(mailer.sent[0]!.text).toContain('http://localhost:3000/reset-password?token=');
    // Only a hash is stored.
    expect(await PasswordResetModel.countDocuments({ tokenHash: token })).toBe(0);

    await request(app).post('/api/v1/auth/password-reset/confirm').send({ token, newPassword: 'short' }).expect(400);
    await request(app).post('/api/v1/auth/password-reset/confirm').send({ token, newPassword: 'a-brand-new-passphrase' }).expect(200);
    await request(app).get('/api/v1/users/me').set('Authorization', bearer(registered)).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: 'forgetful@example.test', password: PASSWORD }).expect(401);
    await request(app).post('/api/v1/auth/login').send({ email: 'forgetful@example.test', password: 'a-brand-new-passphrase' }).expect(200);
    const reused = await request(app).post('/api/v1/auth/password-reset/confirm').send({ token, newPassword: 'yet-another-passphrase' }).expect(400);
    expect(reused.body.error.code).toBe('INVALID_RESET_TOKEN');
  });

  it('answers the same for unknown addresses, keeps only the newest link and lets links expire', async () => {
    expect(await requestReset('nobody@example.test')).toBeNull();
    await register({ email: 'twice@example.test' }).expect(201);
    const first = await requestReset('twice@example.test');
    const second = await requestReset('twice@example.test');
    await request(app).post('/api/v1/auth/password-reset/confirm').send({ token: first, newPassword: 'a-brand-new-passphrase' }).expect(400);
    await PasswordResetModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await request(app).post('/api/v1/auth/password-reset/confirm').send({ token: second, newPassword: 'a-brand-new-passphrase' }).expect(400);
  });

  it('sends at most three emails per account per hour, and reports when email is off', async () => {
    await register({ email: 'many@example.test' }).expect(201);
    for (let i = 0; i < 5; i += 1) await request(app).post('/api/v1/auth/password-reset/request').send({ email: 'many@example.test' }).expect(202);
    expect(mailer.sent).toHaveLength(3);
    setMailer({ name: 'none', enabled: false, send: async () => undefined });
    const off = await request(app).post('/api/v1/auth/password-reset/request').send({ email: 'many@example.test' }).expect(503);
    expect(off.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect((await request(app).get('/api/v1/auth/options').expect(200)).body.data).toEqual({ googleEnabled: false, passwordResetEnabled: false });
  });
});

describe('Google sign-in', () => {
  function fakeGoogle(identity: GoogleIdentity): GoogleClient {
    return {
      enabled: true,
      authorizationUrl: () => 'https://accounts.google.com/o/oauth2/v2/auth?fake=1',
      identify: async () => identity,
    } as unknown as GoogleClient;
  }
  const callback = () => request(app).post('/api/v1/auth/google/callback').send({ code: 'code', codeVerifier: 'v'.repeat(43), nonce: 'n'.repeat(32) });

  it('is unavailable until configured', async () => {
    const res = await request(app).post('/api/v1/auth/google/authorization').send({ state: 's'.repeat(32), nonce: 'n'.repeat(32), codeChallenge: 'c'.repeat(43) }).expect(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('creates a verified shopper account, then signs the same Google account in again', async () => {
    setGoogleClient(fakeGoogle({ subject: 'g-1', email: 'new@example.test', name: 'New Shopper' }));
    expect((await request(app).post('/api/v1/auth/google/authorization').send({ state: 's'.repeat(32), nonce: 'n'.repeat(32), codeChallenge: 'c'.repeat(43) }).expect(200)).body.data.url).toMatch(/^https:\/\/accounts\.google\.com/);
    const first = await callback().expect(200);
    expect(first.body.data).toMatchObject({ created: true, user: { email: 'new@example.test', name: 'New Shopper', emailVerified: true, hasPassword: false, googleLinked: true, location: null } });
    const again = await callback().expect(200);
    expect(again.body.data).toMatchObject({ created: false, user: { id: first.body.data.user.id } });
  });

  it('links an existing shopper with the same email, and never signs staff in', async () => {
    const existing = await register({ email: 'linked@example.test' }).expect(201);
    setGoogleClient(fakeGoogle({ subject: 'g-2', email: 'linked@example.test', name: null }));
    const res = await callback().expect(200);
    expect(res.body.data).toMatchObject({ created: false, user: { id: existing.body.data.user.id, googleLinked: true, emailVerified: true, hasPassword: true } });

    const staff = await signInAs(app, 'admin', { email: 'staff@example.test' });
    setGoogleClient(fakeGoogle({ subject: 'g-3', email: 'staff@example.test', name: null }));
    expect((await callback().expect(403)).body.error.message).toMatch(/Staff accounts sign in with their email and password/);
    expect((await UserModel.findById(staff.user._id).lean())?.googleSubject).toBeNull();
  });
});

describe('deleting an account', () => {
  it('deletes the shopper and everything that belongs to them, after the password check', async () => {
    const res = await register({ email: 'leaving@example.test' }).expect(201);
    const auth = bearer(res);
    const world = await dealWorld(app, (await signInAs(app, 'admin')).auth);
    await request(app).post('/api/v1/me/favorites').set('Authorization', auth).send({ type: 'product', id: world.product.id }).expect(201);
    await request(app).post('/api/v1/me/shopping-lists').set('Authorization', auth).send({ name: 'Weekly', location: TORONTO }).expect(201);

    await request(app).delete('/api/v1/users/me').set('Authorization', auth).send({ currentPassword: 'wrong-password-here' }).expect(400);
    await request(app).delete('/api/v1/users/me').set('Authorization', auth).send({ currentPassword: PASSWORD }).expect(200);
    const userId = res.body.data.user.id;
    expect(await UserModel.countDocuments({ _id: userId })).toBe(0);
    expect(await FavoriteModel.countDocuments({ userId })).toBe(0);
    expect(await ShoppingListModel.countDocuments({ userId })).toBe(0);
    expect(await SessionModel.countDocuments({ userId })).toBe(0);
    await request(app).get('/api/v1/users/me').set('Authorization', auth).expect(401);
  });

  it('asks Google-only shoppers to type DELETE, and refuses staff', async () => {
    setGoogleClient({ enabled: true, identify: async () => ({ subject: 'g-9', email: 'google-only@example.test', name: null }) } as unknown as GoogleClient);
    const google = await request(app).post('/api/v1/auth/google/callback').send({ code: 'code', codeVerifier: 'v'.repeat(43), nonce: 'n'.repeat(32) }).expect(200);
    await request(app).delete('/api/v1/users/me').set('Authorization', bearer(google)).send({}).expect(400);
    await request(app).delete('/api/v1/users/me').set('Authorization', bearer(google)).send({ confirm: 'DELETE' }).expect(200);
    const staff = await signInAs(app, 'admin');
    await request(app).delete('/api/v1/users/me').set('Authorization', staff.auth).send({ currentPassword: 'x' }).expect(403);
  });
});
