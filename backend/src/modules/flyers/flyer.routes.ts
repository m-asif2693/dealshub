import { type Request, type Response, Router } from 'express';
import { requirePermission } from '../../middleware/authenticate';
import { publicCache } from '../../middleware/cache-control';
import { singleImageUpload } from '../../middleware/upload';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { locationService } from '../locations/location.service';
import { FLYER_PAGE_MAX_UPLOAD_BYTES } from '../media/image';
import { flyerService } from './flyer.service';
import {
  createFlyerRequestSchema,
  flyerActionRequestSchema,
  flyerFacetsRequestSchema,
  flyerIdParamsSchema,
  flyerPageParamsSchema,
  listAdminFlyersRequestSchema,
  listPublicFlyersRequestSchema,
  publicFlyerRequestSchema,
  reorderFlyerPagesRequestSchema,
  updateFlyerRequestSchema,
} from './flyer.validation';

/** Public, location-scoped weekly flyers (spec 11.2). Only published flyers are returned. */
export const flyerRoutes = Router();

/** GET /flyers?country&region&city[&retailer&store&week&timing] */
flyerRoutes.get('/', publicCache(60), async (req: Request, res: Response) => {
  const { query } = parseRequest(listPublicFlyersRequestSchema, req);
  const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
  const { items, meta } = await flyerService.listPublic(location, query);
  sendSuccess(res, items, { meta: { ...meta } });
});

/** GET /flyers/facets?country&region&city - retailers, stores and weeks to filter by. */
flyerRoutes.get('/facets', publicCache(60), async (req: Request, res: Response) => {
  const { query } = parseRequest(flyerFacetsRequestSchema, req);
  sendSuccess(res, await flyerService.facets(await locationService.resolve(query)));
});

/** GET /flyers/:flyerSlug?country&region&city - details, link to the original, pages where permitted. */
flyerRoutes.get('/:flyerSlug', publicCache(60), async (req: Request, res: Response) => {
  const { params, query } = parseRequest(publicFlyerRequestSchema, req);
  sendSuccess(res, await flyerService.getPublic(await locationService.resolve(query), params.flyerSlug));
});

/** Mounted under /admin/flyers (authentication and admin access are checked there). */
export const adminFlyerRoutes = Router();
const canRead = requirePermission('flyers:read');
const canWrite = requirePermission('flyers:write');

adminFlyerRoutes.get('/', canRead, async (req: Request, res: Response) => {
  const { query } = parseRequest(listAdminFlyersRequestSchema, req);
  const { items, meta, counts } = await flyerService.listAdmin(query);
  sendSuccess(res, items, { meta: { ...meta, counts } });
});

adminFlyerRoutes.post('/', canWrite, async (req: Request, res: Response) => {
  const { body } = parseRequest(createFlyerRequestSchema, req);
  sendSuccess(res, await flyerService.create(body, actorFromRequest(req)), { statusCode: 201 });
});

adminFlyerRoutes.get('/:flyerId', canRead, async (req: Request, res: Response) => {
  const { params } = parseRequest(flyerIdParamsSchema, req);
  sendSuccess(res, await flyerService.getAdmin(params.flyerId));
});

adminFlyerRoutes.patch('/:flyerId', canWrite, async (req: Request, res: Response) => {
  const { params, body } = parseRequest(updateFlyerRequestSchema, req);
  sendSuccess(res, await flyerService.update(params.flyerId, body, actorFromRequest(req)));
});

adminFlyerRoutes.delete('/:flyerId', canWrite, async (req: Request, res: Response) => {
  const { params } = parseRequest(flyerIdParamsSchema, req);
  await flyerService.delete(params.flyerId, actorFromRequest(req));
  sendSuccess(res, { deleted: true });
});

adminFlyerRoutes.post('/:flyerId/actions', canWrite, async (req: Request, res: Response) => {
  const { params, body } = parseRequest(flyerActionRequestSchema, req);
  sendSuccess(res, await flyerService.act(params.flyerId, body.action, body.note ?? null, actorFromRequest(req)));
});

adminFlyerRoutes.post('/:flyerId/pages', canWrite, singleImageUpload('image', FLYER_PAGE_MAX_UPLOAD_BYTES), async (req: Request, res: Response) => {
  const { params } = parseRequest(flyerIdParamsSchema, req);
  if (!req.file) throw AppError.invalidField('image', 'Choose a page image to upload');
  sendSuccess(res, await flyerService.addPage(params.flyerId, req.file.buffer, actorFromRequest(req)), { statusCode: 201 });
});

adminFlyerRoutes.put('/:flyerId/pages/order', canWrite, async (req: Request, res: Response) => {
  const { params, body } = parseRequest(reorderFlyerPagesRequestSchema, req);
  sendSuccess(res, await flyerService.reorderPages(params.flyerId, body.pageIds, actorFromRequest(req)));
});

adminFlyerRoutes.delete('/:flyerId/pages/:pageId', canWrite, async (req: Request, res: Response) => {
  const { params } = parseRequest(flyerPageParamsSchema, req);
  sendSuccess(res, await flyerService.removePage(params.flyerId, params.pageId, actorFromRequest(req)));
});
