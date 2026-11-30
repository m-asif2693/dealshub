import type { Request, Response } from 'express';
import { getDuplicateScanStatus, requestDuplicateScan } from '../../jobs/catalogue-jobs';
import { sendSuccess } from '../../utils/api-response';
import { AppError, ErrorCodes } from '../../utils/app-error';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { matchReviewService } from './match-review.service';
import {
  listMatchReviewsRequestSchema,
  matchReviewIdParamsSchema,
  productReviewsParamsSchema,
  resolveMatchReviewRequestSchema,
} from './match-review.validation';

export const matchReviewController = {
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listMatchReviewsRequestSchema, req);
    const { items, meta } = await matchReviewService.list(query.status, query);
    sendSuccess(res, items, { meta: { ...meta } });
  },

  async get(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(matchReviewIdParamsSchema, req);
    sendSuccess(res, await matchReviewService.get(params.reviewId));
  },

  async resolve(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(resolveMatchReviewRequestSchema, req);
    sendSuccess(res, await matchReviewService.resolve(params.reviewId, body, actorFromRequest(req)));
  },

  async forProduct(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(productReviewsParamsSchema, req);
    sendSuccess(res, await matchReviewService.listForProduct(params.productId));
  },

  /** GET /admin/match-reviews/scan - state of the duplicate scan job. */
  async scanStatus(_req: Request, res: Response): Promise<void> {
    sendSuccess(res, await getDuplicateScanStatus());
  },

  /** POST /admin/match-reviews/scan - start a duplicate scan now (runs in the background worker). */
  async requestScan(req: Request, res: Response): Promise<void> {
    const actor = actorFromRequest(req);
    const result = await requestDuplicateScan(actor.userId);
    if (!result.queued) {
      throw new AppError(503, ErrorCodes.SERVICE_UNAVAILABLE, 'Background jobs are not available right now (Redis is not reachable). Try again later.');
    }
    sendSuccess(res, { alreadyQueued: result.alreadyQueued, status: await getDuplicateScanStatus() }, { statusCode: 202 });
  },
};
