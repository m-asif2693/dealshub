import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { retailerService } from './retailer.service';
import {
  createRetailerRequestSchema,
  getRetailerRequestSchema,
  listAdminRetailersRequestSchema,
  retailerIdParamsSchema,
  updateRetailerRequestSchema,
  uploadLogoRequestSchema,
} from './retailer.validation';

export const retailerController = {
  /** GET /retailers?country&region&city - retailers with stores in the city. */
  async listForCity(req: Request, res: Response): Promise<void> {
    if (!req.location) throw AppError.internal(new Error('requireLocation() did not run'));
    sendSuccess(res, await retailerService.listForCity(req.location));
  },

  /** GET /retailers/:retailerSlug?country=ca */
  async get(req: Request, res: Response): Promise<void> {
    const { params, query } = parseRequest(getRetailerRequestSchema, req);
    sendSuccess(res, await retailerService.getPublic(query.country, params.retailerSlug));
  },
};

export const adminRetailerController = {
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listAdminRetailersRequestSchema, req);
    const { items, meta } = await retailerService.listAdmin(query);
    sendSuccess(res, items, { meta: { ...meta } });
  },

  async get(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(retailerIdParamsSchema, req);
    sendSuccess(res, await retailerService.getAdmin(params.retailerId));
  },

  async create(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(createRetailerRequestSchema, req);
    sendSuccess(res, await retailerService.create(body, actorFromRequest(req)), { statusCode: 201 });
  },

  async update(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(updateRetailerRequestSchema, req);
    sendSuccess(res, await retailerService.update(params.retailerId, body, actorFromRequest(req)));
  },

  async archive(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(retailerIdParamsSchema, req);
    sendSuccess(res, await retailerService.archive(params.retailerId, actorFromRequest(req)));
  },

  async restore(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(retailerIdParamsSchema, req);
    sendSuccess(res, await retailerService.restore(params.retailerId, actorFromRequest(req)));
  },

  async remove(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(retailerIdParamsSchema, req);
    await retailerService.delete(params.retailerId, actorFromRequest(req));
    sendSuccess(res, { deleted: true });
  },

  async uploadLogo(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(uploadLogoRequestSchema, req);
    if (!req.file) throw AppError.invalidField('logo', 'Choose an image to upload');
    const dto = await retailerService.uploadLogo(
      params.retailerId,
      { file: req.file.buffer, permissionBasis: body.permissionBasis, permissionNotes: body.permissionNotes },
      actorFromRequest(req),
    );
    sendSuccess(res, dto);
  },

  async removeLogo(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(retailerIdParamsSchema, req);
    sendSuccess(res, await retailerService.removeLogo(params.retailerId, actorFromRequest(req)));
  },
};
