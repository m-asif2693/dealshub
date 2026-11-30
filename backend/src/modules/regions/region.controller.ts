import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { parseRequest } from '../../validators/request';
import { regionService } from './region.service';
import { listRegionsRequestSchema } from './region.validation';

export const regionController = {
  /** GET /regions?country=ca */
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listRegionsRequestSchema, req);
    sendSuccess(res, await regionService.listAvailable(query.country));
  },
};
