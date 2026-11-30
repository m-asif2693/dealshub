import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { requireCollector } from '../../middleware/collector-auth';
import { requirePermission } from '../../middleware/authenticate';
import { noStore } from '../../middleware/cache-control';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { paginationQuerySchema } from '../../utils/pagination';
import { objectIdSchema } from '../../validators/common';
import { parseRequest, toErrorDetails } from '../../validators/request';
import { SYNC_RUN_STATUSES } from './collection.models';
import { collectionService } from './collection.service';
import { claimRequestSchema, completeRequestSchema, idempotencyKeySchema, ingestRequestSchema, runIdParamsSchema } from './ingestion.validation';

/**
 * /api/v1/scraping - the collector protocol (service credential, never cached):
 *   POST /runs/claim             -> the next queued run of an adapter the collector has (204: none)
 *   POST /runs/:runId/heartbeat  -> still working
 *   POST /runs/:runId/records    -> a batch of offers (Idempotency-Key header)
 *   POST /runs/:runId/complete   -> finished (succeeded / failed, collector-side rejections)
 * A 409 with `context.reason = "run_not_active"` tells the collector to stop (source disabled,
 * permission revoked or run cancelled).
 */
export function buildCollectorRouter(): Router {
  const router = Router();
  router.use(noStore, requireCollector());

  router.post('/runs/claim', async (req: Request, res: Response) => {
    const { body } = parseRequest(claimRequestSchema, req);
    const claimed = await collectionService.claim(body.collectorId, body.adapters);
    if (!claimed) {
      res.status(204).end();
      return;
    }
    sendSuccess(res, claimed);
  });

  router.post('/runs/:runId/heartbeat', async (req: Request, res: Response) => {
    const { params } = parseRequest(runIdParamsSchema, req);
    sendSuccess(res, await collectionService.heartbeat(params.runId));
  });

  router.post('/runs/:runId/records', async (req: Request, res: Response) => {
    const { params, body } = parseRequest(ingestRequestSchema, req);
    const key = idempotencyKeySchema.safeParse(req.get('idempotency-key'));
    if (!key.success) throw AppError.validation(toErrorDetails(key.error).map((detail) => ({ ...detail, path: 'headers.idempotency-key' })));
    const result = await collectionService.ingest(params.runId, key.data, body.records);
    if (result.replayed) res.setHeader('Idempotent-Replay', 'true');
    sendSuccess(res, { results: result.results, counts: result.counts });
  });

  router.post('/runs/:runId/complete', async (req: Request, res: Response) => {
    const { params, body } = parseRequest(completeRequestSchema, req);
    sendSuccess(res, await collectionService.complete(params.runId, body));
  });

  return router;
}

const listRunsRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    sourceId: objectIdSchema.optional(),
    status: z.enum(SYNC_RUN_STATUSES).optional(),
  }),
});

const listRejectionsRequestSchema = z.object({
  query: paginationQuerySchema.extend({ sourceId: objectIdSchema.optional(), syncRunId: objectIdSchema.optional() }),
});

/** Mounted under /admin (authentication and admin access are checked there). */
export const adminCollectionRoutes = Router();
adminCollectionRoutes.get('/sync-runs', requirePermission('sources:read'), async (req: Request, res: Response) => {
  const { query } = parseRequest(listRunsRequestSchema, req);
  const { items, meta, counts } = await collectionService.listRuns(query);
  sendSuccess(res, items, { meta: { ...meta, counts } });
});
adminCollectionRoutes.get('/sync-runs/:runId', requirePermission('sources:read'), async (req: Request, res: Response) => {
  const { params } = parseRequest(runIdParamsSchema, req);
  sendSuccess(res, await collectionService.getRun(params.runId));
});
adminCollectionRoutes.get('/ingestion-rejections', requirePermission('sources:read'), async (req: Request, res: Response) => {
  const { query } = parseRequest(listRejectionsRequestSchema, req);
  const { items, meta } = await collectionService.listRejections(query);
  sendSuccess(res, items, { meta: { ...meta } });
});
