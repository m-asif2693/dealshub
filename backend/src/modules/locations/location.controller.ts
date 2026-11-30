import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { locationService } from './location.service';

export const locationController = {
  /** GET /locations/resolve - echoes the context resolved by `requireLocation()`. */
  resolve(req: Request, res: Response): void {
    if (!req.location) throw AppError.internal(new Error('requireLocation() did not run'));
    sendSuccess(res, req.location);
  },

  /** GET /locations/tree - every available country with its regions and cities. */
  async tree(_req: Request, res: Response): Promise<void> {
    sendSuccess(res, await locationService.getTree());
  },
};
