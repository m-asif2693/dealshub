import jwt from 'jsonwebtoken';
import { describeError } from '../../src/cli/cli-utils';
import {
  checkPasswordPolicy,
  hashPassword,
  PASSWORD_MIN_LENGTH,
  verifyAgainstDummyHash,
  verifyPassword,
} from '../../src/modules/auth/password.service';
import { hasPermission, PERMISSIONS, permissionsFor } from '../../src/modules/auth/permissions';
import {
  generateRefreshToken,
  hashToken,
  signAccessToken,
  verifyAccessToken,
} from '../../src/modules/auth/token.service';
import { AppError } from '../../src/utils/app-error';

const SUB = '64b7f0c2a1b2c3d4e5f60718';
const SID = '64b7f0c2a1b2c3d4e5f60719';

describe('password policy', () => {
  it('accepts long passphrases without composition rules', () => {
    expect(checkPasswordPolicy('correct horse battery staple')).toEqual([]);
  });

  it(`requires at least ${PASSWORD_MIN_LENGTH} characters`, () => {
    expect(checkPasswordPolicy('short-pass')).toContain(`Use at least ${PASSWORD_MIN_LENGTH} characters`);
  });

  it('rejects repetitive, common and email-based passwords', () => {
    expect(checkPasswordPolicy('aaaaaaaaaaaaaaaa')).toContain('Use a less repetitive password');
    expect(checkPasswordPolicy('Password1234')).toContain('This password is too common');
    expect(checkPasswordPolicy('jane.doe-is-great', { email: 'Jane.Doe@example.com' })).toContain(
      'Do not include your email address in your password',
    );
  });

  it('caps the length to keep hashing bounded', () => {
    expect(checkPasswordPolicy('x'.repeat(100) + 'abcdefghijklmnopqrstuvwxyz1234')).toContain('Use at most 128 characters');
  });
});

describe('password hashing (argon2id)', () => {
  it('hashes with argon2id and verifies only the right password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(verifyPassword(hash, 'correct horse battery staple')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'wrong horse battery staple')).resolves.toBe(false);
  });

  it('normalises Unicode so equivalent input verifies', async () => {
    const composed = 'café-au-lait-du-matin';
    const decomposed = 'café-au-lait-du-matin';
    const hash = await hashPassword(composed);
    await expect(verifyPassword(hash, decomposed)).resolves.toBe(true);
  });

  it('treats malformed hashes as a failed verification', async () => {
    await expect(verifyPassword('not-a-hash', 'anything-at-all')).resolves.toBe(false);
    await expect(verifyAgainstDummyHash('anything-at-all')).resolves.toBeUndefined();
  });
});

describe('access tokens', () => {
  it('round-trips the user and session ids with an expiry', () => {
    const before = Date.now();
    const { token, expiresAt } = signAccessToken({ sub: SUB, sid: SID });
    expect(verifyAccessToken(token)).toEqual({ sub: SUB, sid: SID });
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 899_000);
    expect(jwt.decode(token, { complete: true })?.header.alg).toBe('HS256');
  });

  it('reports expired tokens with TOKEN_EXPIRED', () => {
    const { token } = signAccessToken({ sub: SUB, sid: SID }, -60);
    expect(() => verifyAccessToken(token)).toThrow(expect.objectContaining({ code: 'TOKEN_EXPIRED', statusCode: 401 }));
  });

  it('rejects tokens signed with another secret, another algorithm or another audience', () => {
    const forged = jwt.sign({ sid: SID }, 'some-other-secret-0123456789abcdef', { subject: SUB, issuer: 'dealshub-api', audience: 'dealshub' });
    expect(() => verifyAccessToken(forged)).toThrow(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    const unsigned = jwt.sign({ sid: SID, sub: SUB }, '', { algorithm: 'none' });
    expect(() => verifyAccessToken(unsigned)).toThrow(expect.objectContaining({ code: 'UNAUTHORIZED' }));

    const otherAudience = jwt.sign({ sid: SID }, process.env.JWT_ACCESS_SECRET!, {
      subject: SUB,
      issuer: 'dealshub-api',
      audience: 'someone-else',
    });
    expect(() => verifyAccessToken(otherAudience)).toThrow(expect.objectContaining({ code: 'UNAUTHORIZED' }));
  });

  it('rejects tokens whose ids are not ObjectIds', () => {
    const odd = jwt.sign({ sid: 'abc' }, process.env.JWT_ACCESS_SECRET!, { subject: SUB, issuer: 'dealshub-api', audience: 'dealshub' });
    expect(() => verifyAccessToken(odd)).toThrow(expect.objectContaining({ code: 'UNAUTHORIZED' }));
  });
});

describe('refresh tokens', () => {
  it('are 256-bit, URL-safe and stored only as SHA-256 hashes', () => {
    const token = generateRefreshToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateRefreshToken()).not.toBe(token);
    expect(hashToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(token)).toBe(hashToken(token));
  });
});

describe('permissions', () => {
  it('gives shoppers no admin access', () => {
    expect(permissionsFor('user')).toEqual([]);
    expect(hasPermission('user', 'admin:access')).toBe(false);
  });

  it('gives data reviewers read-only access to retailers and stores', () => {
    expect(hasPermission('data_reviewer', 'retailers:read')).toBe(true);
    expect(hasPermission('data_reviewer', 'retailers:write')).toBe(false);
    expect(hasPermission('data_reviewer', 'stores:write')).toBe(false);
    expect(hasPermission('data_reviewer', 'audit:read')).toBe(false);
  });

  it('lets admins manage retailers and stores, and super admins do everything', () => {
    expect(hasPermission('admin', 'retailers:write')).toBe(true);
    expect(hasPermission('admin', 'stores:write')).toBe(true);
    expect(permissionsFor('super_admin')).toEqual([...PERMISSIONS]);
  });
});

describe('CLI error descriptions', () => {
  it('lists validation details under the message', () => {
    const single = AppError.validation([{ path: 'password', message: 'Use at least 12 characters' }], 'Use at least 12 characters');
    expect(describeError(single)).toBe('Use at least 12 characters');
    const several = AppError.validation(
      [
        { path: 'password', message: 'Use at least 12 characters' },
        { path: 'password', message: 'This password is too common' },
      ],
      'Use at least 12 characters',
    );
    expect(describeError(several)).toBe('Use at least 12 characters\n  - This password is too common');
    expect(describeError(new Error('boom'))).toBe('boom');
  });
});
