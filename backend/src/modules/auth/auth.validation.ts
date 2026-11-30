import { z } from 'zod';

export const emailSchema = z
  .string({ error: 'Enter your email address' })
  .trim()
  .toLowerCase()
  .max(254, 'Email address is too long')
  .pipe(z.email('Enter a valid email address'));

/** Upper bound only; the password policy applies when a password is set, not when signing in. */
const passwordInputSchema = z.string({ error: 'Enter your password' }).min(1, 'Enter your password').max(256, 'Password is too long');

/** Refresh tokens are 32 random bytes encoded as base64url (43 characters). */
const refreshTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/, 'Invalid refresh token');

export const loginRequestSchema = z.object({
  body: z.object({ email: emailSchema, password: passwordInputSchema }),
});

export const refreshRequestSchema = z.object({
  body: z.object({ refreshToken: refreshTokenSchema }),
});

export const logoutRequestSchema = z.object({
  body: z.object({ refreshToken: refreshTokenSchema.optional() }).default({}),
});
