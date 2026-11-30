import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseEnv } from '../../src/config/env';
import { type FetchLike, GoogleClient } from '../../src/modules/accounts/google-client';
import { createMailer, FileMailer } from '../../src/modules/mail/mailer';

const config = { clientId: 'client-123.apps.googleusercontent.com', clientSecret: 'secret-xyz-0123', redirectUri: 'https://dealshub.test/auth/google/callback' };
const NOW = new Date('2026-11-26T15:00:00Z');

function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature`;
}

const goodClaims = {
  iss: 'https://accounts.google.com',
  aud: config.clientId,
  exp: Math.floor(NOW.getTime() / 1000) + 600,
  nonce: 'n'.repeat(32),
  sub: '1234567890',
  email: 'Shopper@Example.com',
  email_verified: true,
  name: 'Sam Shopper',
};

function clientWith(claims: Record<string, unknown> | null, ok = true) {
  const calls: { url: string; body: string }[] = [];
  const fetcher: FetchLike = async (url, init) => {
    calls.push({ url, body: init.body });
    return { ok, status: ok ? 200 : 400, json: async () => (claims ? { id_token: idToken(claims) } : {}) };
  };
  return { client: new GoogleClient(() => config, fetcher, () => NOW), calls };
}

describe('Google sign-in', () => {
  it('builds the authorisation URL with PKCE, state and nonce', () => {
    const url = new URL(clientWith(goodClaims).client.authorizationUrl({ state: 's'.repeat(32), codeChallenge: 'c'.repeat(43), nonce: 'n'.repeat(32) }));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
    });
  });

  it('exchanges the code with the secret and verifier, and returns the verified identity', async () => {
    const { client, calls } = clientWith(goodClaims);
    await expect(client.identify({ code: 'code-1', codeVerifier: 'v'.repeat(43), nonce: 'n'.repeat(32) })).resolves.toEqual({
      subject: '1234567890',
      email: 'shopper@example.com',
      name: 'Sam Shopper',
    });
    const body = new URLSearchParams(calls[0]!.body);
    expect(calls[0]!.url).toBe('https://oauth2.googleapis.com/token');
    expect(Object.fromEntries(body)).toMatchObject({ code: 'code-1', code_verifier: 'v'.repeat(43), client_secret: config.clientSecret, grant_type: 'authorization_code' });
  });

  it.each([
    ['another audience', { aud: 'someone-else' }, /audience/],
    ['another issuer', { iss: 'https://evil.example' }, /issuer/],
    ['an expired token', { exp: Math.floor(NOW.getTime() / 1000) - 3600 }, /expired/],
    ['another nonce', { nonce: 'x'.repeat(32) }, /does not match/],
    ['an unverified email', { email_verified: false }, /verified email/],
  ])('refuses %s', async (_label, overrides, message) => {
    const { client } = clientWith({ ...goodClaims, ...overrides });
    await expect(client.identify({ code: 'c', codeVerifier: 'v'.repeat(43), nonce: 'n'.repeat(32) })).rejects.toThrow(message);
  });

  it('refuses a code Google did not accept, and reports when it is not configured', async () => {
    await expect(clientWith(goodClaims, false).client.identify({ code: 'c', codeVerifier: 'v'.repeat(43), nonce: 'n'.repeat(32) })).rejects.toThrow(/did not accept/);
    const off = new GoogleClient(() => null);
    expect(off.enabled).toBe(false);
    expect(() => off.authorizationUrl({ state: 's', codeChallenge: 'c', nonce: 'n' })).toThrow(/not available/);
  });
});

describe('email', () => {
  const base = { MONGODB_URI: 'mongodb://localhost/x', JWT_ACCESS_SECRET: 'j'.repeat(32) };
  const valid = (source: Record<string, string>) => {
    try {
      parseEnv(source);
      return true;
    } catch {
      return false;
    }
  };

  it('writes messages to the local outbox in development', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'dealshub-mail-'));
    await new FileMailer(dir, 'DealsHub <no-reply@x.test>').send({ kind: 'test', to: 'a@b.test', subject: 'Hello', text: 'Body' });
    const [file] = await readdir(dir);
    expect(JSON.parse(await readFile(path.join(dir, file!), 'utf8'))).toMatchObject({ to: 'a@b.test', subject: 'Hello', text: 'Body', from: 'DealsHub <no-reply@x.test>' });
  });

  it('defaults to the outbox in development and to no email in production', () => {
    expect(createMailer(parseEnv({ ...base, NODE_ENV: 'development' })).name).toBe('file');
    expect(createMailer(parseEnv({ ...base, NODE_ENV: 'production', REDIS_URL: 'redis://r', INTERNAL_API_KEY: 'k'.repeat(32) })).enabled).toBe(false);
  });

  it('refuses development mail drivers and plain-http Google callbacks in production, and half a Google setup anywhere', () => {
    const production = { ...base, NODE_ENV: 'production', REDIS_URL: 'redis://r', INTERNAL_API_KEY: 'k'.repeat(32) };
    expect(valid({ ...production, MAIL_DRIVER: 'file' })).toBe(false);
    expect(valid({ ...production, MAIL_DRIVER: 'ses' })).toBe(false);
    expect(valid({ ...production, MAIL_DRIVER: 'ses', SES_REGION: 'ca-central-1' })).toBe(true);
    const google = { GOOGLE_CLIENT_ID: 'id-0123456789', GOOGLE_CLIENT_SECRET: 'secret-0123456789' };
    expect(valid({ ...production, ...google, GOOGLE_REDIRECT_URI: 'http://dealshub.ca/auth/google/callback' })).toBe(false);
    expect(valid({ ...production, ...google, GOOGLE_REDIRECT_URI: 'https://dealshub.ca/auth/google/callback' })).toBe(true);
    expect(valid({ ...base, ...google })).toBe(false);
  });
});
