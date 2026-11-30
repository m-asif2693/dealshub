import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/authenticate';
import { nextScheduledRun } from '../../jobs/collection-jobs';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { paginationQuerySchema } from '../../utils/pagination';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { hasPermission } from '../auth/permissions';
import { collectionService } from '../collection/collection.service';
import { ADAPTER_KEYS, ADAPTERS, COLLECTION_METHOD_LABELS, COLLECTION_METHODS } from './source-rules';
import { sourceService } from './source.service';
import {
  createSourceRequestSchema,
  listSourcesRequestSchema,
  permissionDecisionRequestSchema,
  sourceIdParamsSchema,
  updateSourceRequestSchema,
} from './source.validation';

function canApprove(req: Request): boolean {
  if (!req.auth) throw AppError.unauthorized();
  return hasPermission(req.auth.role, 'sources:approve');
}

/** Mounted under /admin/sources (authentication and admin access are checked there). */
export const adminSourceRoutes = Router();
const canRead = requirePermission('sources:read');
const canWrite = requirePermission('sources:write');

/** Choices for the source form: collection methods and the collectors that exist. */
adminSourceRoutes.get('/options', canRead, (_req: Request, res: Response) => {
  sendSuccess(res, {
    collectionMethods: COLLECTION_METHODS.map((value) => ({ value, label: COLLECTION_METHOD_LABELS[value] })),
    adapters: ADAPTER_KEYS.map((key) => ({ key, label: ADAPTERS[key].label, methods: ADAPTERS[key].methods })),
  });
});

adminSourceRoutes.get('/', canRead, async (req: Request, res: Response) => {
  const { query } = parseRequest(listSourcesRequestSchema, req);
  const { items, meta } = await sourceService.list(query);
  sendSuccess(res, items, { meta: { ...meta } });
});

adminSourceRoutes.post('/', canWrite, async (req: Request, res: Response) => {
  const { body } = parseRequest(createSourceRequestSchema, req);
  sendSuccess(res, await sourceService.create(body, actorFromRequest(req), canApprove(req)), { statusCode: 201 });
});

adminSourceRoutes.get('/:sourceId', canRead, async (req: Request, res: Response) => {
  const { params } = parseRequest(sourceIdParamsSchema, req);
  const [source, nextRunAt] = await Promise.all([sourceService.get(params.sourceId), nextScheduledRun(params.sourceId)]);
  sendSuccess(res, { ...source, nextRunAt });
});

adminSourceRoutes.patch('/:sourceId', canWrite, async (req: Request, res: Response) => {
  const { params, body } = parseRequest(updateSourceRequestSchema, req);
  sendSuccess(res, await sourceService.update(params.sourceId, body, actorFromRequest(req), canApprove(req)));
});

adminSourceRoutes.delete('/:sourceId', canWrite, async (req: Request, res: Response) => {
  const { params } = parseRequest(sourceIdParamsSchema, req);
  await sourceService.delete(params.sourceId, actorFromRequest(req));
  sendSuccess(res, { deleted: true });
});

adminSourceRoutes.post('/:sourceId/permission', requirePermission('sources:approve'), async (req: Request, res: Response) => {
  const { params, body } = parseRequest(permissionDecisionRequestSchema, req);
  sendSuccess(res, await sourceService.decidePermission(params.sourceId, body, actorFromRequest(req)));
});

adminSourceRoutes.post('/:sourceId/enable', canWrite, async (req: Request, res: Response) => {
  const { params } = parseRequest(sourceIdParamsSchema, req);
  sendSuccess(res, await sourceService.setEnabled(params.sourceId, true, actorFromRequest(req)));
});

adminSourceRoutes.post('/:sourceId/disable', canWrite, async (req: Request, res: Response) => {
  const { params } = parseRequest(sourceIdParamsSchema, req);
  sendSuccess(res, await sourceService.setEnabled(params.sourceId, false, actorFromRequest(req)));
});

/** "Collect now". */
adminSourceRoutes.post('/:sourceId/runs', canWrite, async (req: Request, res: Response) => {
  const { params } = parseRequest(sourceIdParamsSchema, req);
  sendSuccess(res, await sourceService.requestRun(params.sourceId, actorFromRequest(req)), { statusCode: 201 });
});

adminSourceRoutes.get('/:sourceId/runs', canRead, async (req: Request, res: Response) => {
  const { params } = parseRequest(sourceIdParamsSchema, req);
  const { query } = parseRequest(z.object({ query: paginationQuerySchema }), req);
  const { items, meta } = await collectionService.listRuns({ sourceId: params.sourceId, page: query.page, pageSize: query.pageSize });
  sendSuccess(res, items, { meta: { ...meta } });
});
