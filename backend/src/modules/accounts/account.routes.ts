import { type Request, type Response, Router } from 'express';
import { requireAuth } from '../../middleware/authenticate';
import { noStore } from '../../middleware/cache-control';
import { type AuthRateLimitOptions, createAccountRateLimiters, createLoginRateLimiters } from '../../middleware/rate-limit';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { getClientIp } from '../../utils/client-ip';
import { parseRequest } from '../../validators/request';
import type { ActorContext } from '../audit/actor';
import type { ClientInfo } from '../auth/auth.types';
import { locationService } from '../locations/location.service';
import { accountService } from './account.service';
import {
  changeEmailRequestSchema,
  deleteAccountRequestSchema,
  googleAuthorizationRequestSchema,
  googleCallbackRequestSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerRequestSchema,
  updateProfileRequestSchema,
} from './account.validation';

function clientInfo(req: Request): ClientInfo {
  return { ipAddress: getClientIp(req), userAgent: req.get('user-agent') ?? null };
}

function anonymousActor(req: Request, label: string): ActorContext {
  return { userId: null, role: 'anonymous', label, requestId: req.id === undefined ? null : String(req.id), ipAddress: getClientIp(req) };
}

/** Public account endpoints, mounted under /auth next to sign-in (never cached). */
export function buildAccountAuthRoutes(limits: AuthRateLimitOptions): Router {
  const router = Router();
  router.use(noStore);

  /** GET /auth/options - which sign-in features are configured. */
  router.get('/options', (_req: Request, res: Response) => {
    sendSuccess(res, accountService.options());
  });

  /** POST /auth/register - a shopper account; signs in at once. */
  router.post('/register', ...createAccountRateLimiters(limits, false), async (req: Request, res: Response) => {
    const { body } = parseRequest(registerRequestSchema, req);
    const location = await locationService.resolve(body.location);
    sendSuccess(res, await accountService.register({ name: body.name, email: body.email, password: body.password, location }, clientInfo(req)), { statusCode: 201 });
  });

  /** POST /auth/password-reset/request - always 202 (nothing reveals whether the address is registered). */
  router.post('/password-reset/request', ...createAccountRateLimiters(limits, true), async (req: Request, res: Response) => {
    const { body } = parseRequest(passwordResetRequestSchema, req);
    await accountService.requestPasswordReset(body.email, clientInfo(req));
    sendSuccess(res, { requested: true }, { statusCode: 202 });
  });

  /** POST /auth/password-reset/confirm - sets the new password; every session ends. */
  router.post('/password-reset/confirm', ...createAccountRateLimiters(limits, false), async (req: Request, res: Response) => {
    const { body } = parseRequest(passwordResetConfirmSchema, req);
    await accountService.resetPassword(body.token, body.newPassword, anonymousActor(req, 'password_reset'));
    sendSuccess(res, { reset: true });
  });

  /** POST /auth/google/authorization - the Google URL for this sign-in attempt (503 when not configured). */
  router.post('/google/authorization', ...createAccountRateLimiters(limits, false), (req: Request, res: Response) => {
    const { body } = parseRequest(googleAuthorizationRequestSchema, req);
    sendSuccess(res, { url: accountService.authorizationUrl(body) });
  });

  /** POST /auth/google/callback - exchanges Google's code; signs in (creating a shopper account if needed). */
  router.post('/google/callback', createLoginRateLimiters(limits)[0]!, async (req: Request, res: Response) => {
    const { body } = parseRequest(googleCallbackRequestSchema, req);
    sendSuccess(res, await accountService.signInWithGoogle(body, clientInfo(req)));
  });

  return router;
}

/** The signed-in user's own profile, mounted under /users (after /users/me and /users/me/password). */
export const accountUserRoutes = Router();
accountUserRoutes.use(noStore, requireAuth);

/** PATCH /users/me - name and preferred location (null clears it). */
accountUserRoutes.patch('/me', async (req: Request, res: Response) => {
  if (!req.auth) throw AppError.unauthorized();
  const { body } = parseRequest(updateProfileRequestSchema, req);
  const location = body.location ? await locationService.resolve(body.location) : body.location;
  sendSuccess(res, await accountService.updateProfile(req.auth, { name: body.name, location }));
});

/** PUT /users/me/email - needs the current password. */
accountUserRoutes.put('/me/email', async (req: Request, res: Response) => {
  if (!req.auth) throw AppError.unauthorized();
  const { body } = parseRequest(changeEmailRequestSchema, req);
  sendSuccess(res, await accountService.changeEmail(req.auth, body));
});

/** DELETE /users/me - deletes a shopper account and all its data. */
accountUserRoutes.delete('/me', async (req: Request, res: Response) => {
  if (!req.auth) throw AppError.unauthorized();
  const { body } = parseRequest(deleteAccountRequestSchema, req);
  await accountService.deleteAccount(req.auth, body);
  sendSuccess(res, { deleted: true });
});
