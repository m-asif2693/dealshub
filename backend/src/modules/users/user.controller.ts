import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { userService } from './user.service';
import { changePasswordRequestSchema } from './user.validation';

export const userController = {
  /** GET /users/me - the signed-in user with their permissions. */
  async me(req: Request, res: Response): Promise<void> {
    if (!req.auth) throw AppError.unauthorized();
    sendSuccess(res, await userService.getCurrentUser(req.auth));
  },

  /** PUT /users/me/password - change password; other sessions are signed out. */
  async changePassword(req: Request, res: Response): Promise<void> {
    if (!req.auth) throw AppError.unauthorized();
    const { body } = parseRequest(changePasswordRequestSchema, req);
    sendSuccess(res, await userService.changePassword(req.auth, body, actorFromRequest(req)));
  },
};
