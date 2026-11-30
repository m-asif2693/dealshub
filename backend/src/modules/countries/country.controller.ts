import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { parseRequest } from '../../validators/request';
import { countryService } from './country.service';
import { getCountryRequestSchema } from './country.validation';

export const countryController = {
  /** GET /countries */
  async list(_req: Request, res: Response): Promise<void> {
    sendSuccess(res, await countryService.listAvailable());
  },

  /** GET /countries/:countrySlug */
  async getBySlug(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(getCountryRequestSchema, req);
    sendSuccess(res, await countryService.getAvailable(params.countrySlug));
  },
};
