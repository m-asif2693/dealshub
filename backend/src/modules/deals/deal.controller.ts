import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { hasPermission } from '../auth/permissions';
import { locationService } from '../locations/location.service';
import { dealService } from './deal.service';
import {
  createDealRequestSchema,
  dealActionRequestSchema,
  dealCollectionRequestSchema,
  dealFacetsRequestSchema,
  dealIdParamsSchema,
  listAdminDealsRequestSchema,
  listPublicDealsRequestSchema,
  productOffersRequestSchema,
  updateDealRequestSchema,
} from './deal.validation';

function canReview(req: Request): boolean {
  if (!req.auth) throw AppError.unauthorized();
  return hasPermission(req.auth.role, 'deals:review');
}

export const dealController = {
  /** GET /deals?country&region&city&filters&sort&page - live deals in a city (spec 10). */
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listPublicDealsRequestSchema, req);
    const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
    const { items, meta } = await dealService.listPublic(location, query);
    sendSuccess(res, items, { meta: { ...meta } });
  },

  /** GET /deals/facets?country&region&city - filter choices. */
  async facets(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(dealFacetsRequestSchema, req);
    sendSuccess(res, await dealService.facets(await locationService.resolve(query)));
  },

  /** GET /deals/collections/:name?country&region&city - home page sections. */
  async collection(req: Request, res: Response): Promise<void> {
    const { params, query } = parseRequest(dealCollectionRequestSchema, req);
    sendSuccess(res, await dealService.collection(await locationService.resolve(query), params.name));
  },

  /** GET /products/:productSlug/offers?country&region&city - current offers (spec 12.1). */
  async productOffers(req: Request, res: Response): Promise<void> {
    const { params, query } = parseRequest(productOffersRequestSchema, req);
    const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
    sendSuccess(res, await dealService.offersForProduct(location, params.productSlug));
  },

  /** GET /products/:productSlug/price-history?country&region&city[&days] - verified observations (spec 12.2). */
  async priceHistory(req: Request, res: Response): Promise<void> {
    const { params, query } = parseRequest(productOffersRequestSchema, req);
    const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
    sendSuccess(res, await dealService.priceHistory(location, params.productSlug, query.days));
  },
};

export const adminDealController = {
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listAdminDealsRequestSchema, req);
    const { items, meta, counts } = await dealService.listAdmin(query);
    sendSuccess(res, items, { meta: { ...meta, counts } });
  },

  async get(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(dealIdParamsSchema, req);
    sendSuccess(res, await dealService.getAdmin(params.dealId));
  },

  async create(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(createDealRequestSchema, req);
    const { publish, confirmLargeDiscount, ...input } = body;
    const dto = await dealService.create(input, { publish, confirmLargeDiscount, canReview: canReview(req) }, actorFromRequest(req));
    sendSuccess(res, dto, { statusCode: 201 });
  },

  async update(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(updateDealRequestSchema, req);
    const { publish, confirmLargeDiscount, ...patch } = body;
    sendSuccess(res, await dealService.update(params.dealId, patch, { publish, confirmLargeDiscount, canReview: canReview(req) }, actorFromRequest(req)));
  },

  async act(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(dealActionRequestSchema, req);
    sendSuccess(res, await dealService.act(params.dealId, body.action, body.note ?? null, actorFromRequest(req)));
  },

  async remove(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(dealIdParamsSchema, req);
    await dealService.delete(params.dealId, actorFromRequest(req));
    sendSuccess(res, { deleted: true });
  },
};
