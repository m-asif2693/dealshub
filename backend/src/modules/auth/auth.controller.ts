import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { getClientIp } from '../../utils/client-ip';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { authService } from './auth.service';
import type { ClientInfo } from './auth.types';
import { loginRequestSchema, logoutRequestSchema, refreshRequestSchema } from './auth.validation';

function clientInfo(req: Request): ClientInfo {
  return { ipAddress: getClientIp(req), userAgent: req.get('user-agent') ?? null };
}

export const authController = {
  /** POST /auth/login - email + password -> user and session tokens. */
  async login(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(loginRequestSchema, req);
    sendSuccess(res, await authService.login(body.email, body.password, clientInfo(req)));
  },

  /** POST /auth/refresh - rotates the refresh token and issues a new access token. */
  async refresh(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(refreshRequestSchema, req);
    sendSuccess(res, await authService.refresh(body.refreshToken, clientInfo(req)));
  },

  /** POST /auth/logout - ends the current session. Idempotent; always succeeds. */
  async logout(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(logoutRequestSchema, req);
    await authService.logout({ sessionId: req.auth?.sessionId, refreshToken: body.refreshToken });
    sendSuccess(res, { signedOut: true });
  },

  /** POST /auth/logout-all - ends every session of the signed-in user. */
  async logoutAll(req: Request, res: Response): Promise<void> {
    if (!req.auth) throw AppError.unauthorized();
    const revokedSessions = await authService.logoutAll(req.auth, actorFromRequest(req));
    sendSuccess(res, { revokedSessions });
  },
};
