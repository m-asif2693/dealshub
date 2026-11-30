import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { locationService } from '../locations/location.service';
import { storeService } from './store.service';
import {
  createStoreRequestSchema,
  getStoreRequestSchema,
  listAdminStoresRequestSchema,
  listStoresRequestSchema,
  storeIdParamsSchema,
  updateStoreRequestSchema,
} from './store.validation';

export const storeController = {
  /** GET /stores?country&region&city[&retailer][&page&pageSize] */
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listStoresRequestSchema, req);
    const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
    const { items, meta } = await storeService.listForCity(location, query);
    sendSuccess(res, items, { meta: { ...meta } });
  },

  /** GET /stores/:storeSlug?country&region&city */
  async get(req: Request, res: Response): Promise<void> {
    const { params, query } = parseRequest(getStoreRequestSchema, req);
    const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
    sendSuccess(res, await storeService.getPublic(location, params.storeSlug));
  },
};

export const adminStoreController = {
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listAdminStoresRequestSchema, req);
    const { items, meta } = await storeService.listAdmin(query);
    sendSuccess(res, items, { meta: { ...meta } });
  },

  async get(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(storeIdParamsSchema, req);
    sendSuccess(res, await storeService.getAdmin(params.storeId));
  },

  async create(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(createStoreRequestSchema, req);
    sendSuccess(res, await storeService.create(body, actorFromRequest(req)), { statusCode: 201 });
  },

  async update(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(updateStoreRequestSchema, req);
    sendSuccess(res, await storeService.update(params.storeId, body, actorFromRequest(req)));
  },

  async archive(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(storeIdParamsSchema, req);
    sendSuccess(res, await storeService.archive(params.storeId, actorFromRequest(req)));
  },

  async restore(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(storeIdParamsSchema, req);
    sendSuccess(res, await storeService.restore(params.storeId, actorFromRequest(req)));
  },
};
