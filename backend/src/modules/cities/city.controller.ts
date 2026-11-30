import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { parseRequest } from '../../validators/request';
import { cityService } from './city.service';
import { listCitiesRequestSchema } from './city.validation';

export const cityController = {
  /** GET /cities?country=ca&region=ontario */
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listCitiesRequestSchema, req);
    sendSuccess(res, await cityService.listAvailable(query.country, query.region));
  },
};
