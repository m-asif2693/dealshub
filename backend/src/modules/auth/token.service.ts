import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { AppError, ErrorCodes } from '../../utils/app-error';

const ISSUER = 'dealshub-api';
const AUDIENCE = 'dealshub';
const ALGORITHM = 'HS256';

export interface AccessTokenClaims {
  /** User id. */
  sub: string;
  /** Session id: revoking the session invalidates the token immediately. */
  sid: string;
}

export interface SignedAccessToken {
  token: string;
  expiresAt: Date;
}

export function signAccessToken(claims: AccessTokenClaims, ttlSeconds = env.ACCESS_TOKEN_TTL_SECONDS): SignedAccessToken {
  const token = jwt.sign({ sid: claims.sid }, env.JWT_ACCESS_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: ttlSeconds,
    issuer: ISSUER,
    audience: AUDIENCE,
    subject: claims.sub,
  });
  const { exp } = jwt.decode(token) as { exp: number };
  return { token, expiresAt: new Date(exp * 1000) };
}

/** Verifies signature, algorithm, issuer, audience and expiry. Throws 401 AppErrors. */
export function verifyAccessToken(token: string): AccessTokenClaims {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
      clockTolerance: 5,
    });
    if (typeof payload !== 'object' || typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
      throw new Error('Malformed access token payload');
    }
    if (!/^[a-f\d]{24}$/i.test(payload.sub) || !/^[a-f\d]{24}$/i.test(payload.sid)) {
      throw new Error('Malformed access token identifiers');
    }
    return { sub: payload.sub, sid: payload.sid };
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw AppError.unauthorized('Your session has expired. Please refresh it.', ErrorCodes.TOKEN_EXPIRED);
    }
    throw AppError.unauthorized('Invalid access token');
  }
}

/** 256 bits of randomness, URL-safe. Only its hash is ever stored. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
