import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { locationService } from '../locations/location.service';
import { productService } from './product.service';
import {
  createProductRequestSchema,
  getPublicProductRequestSchema,
  listAdminProductsRequestSchema,
  listBrandsRequestSchema,
  listPublicProductsRequestSchema,
  matchPreviewRequestSchema,
  mergeProductRequestSchema,
  productIdParamsSchema,
  updateProductRequestSchema,
  uploadProductImageRequestSchema,
} from './product.validation';

export const productController = {
  /** GET /products?country&region&city[&category][&q][&page&pageSize&sort] */
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listPublicProductsRequestSchema, req);
    const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
    const { items, meta } = await productService.listPublic(location, query);
    sendSuccess(res, items, { meta: { ...meta } });
  },

  /** GET /products/:productSlug?country&region&city */
  async get(req: Request, res: Response): Promise<void> {
    const { params, query } = parseRequest(getPublicProductRequestSchema, req);
    const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
    sendSuccess(res, await productService.getPublic(location, params.productSlug));
  },
};

export const adminProductController = {
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listAdminProductsRequestSchema, req);
    const { items, meta } = await productService.listAdmin(query);
    sendSuccess(res, items, { meta: { ...meta } });
  },

  async get(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(productIdParamsSchema, req);
    sendSuccess(res, await productService.getAdmin(params.productId));
  },

  async create(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(createProductRequestSchema, req);
    const { distinctFrom, ...input } = body;
    sendSuccess(res, await productService.create(input, actorFromRequest(req), distinctFrom), { statusCode: 201 });
  },

  async update(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(updateProductRequestSchema, req);
    const { product, reviewsRaised } = await productService.update(params.productId, body, actorFromRequest(req));
    sendSuccess(res, product, { meta: { reviewsRaised } });
  },

  async archive(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(productIdParamsSchema, req);
    sendSuccess(res, await productService.archive(params.productId, actorFromRequest(req)));
  },

  async restore(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(productIdParamsSchema, req);
    sendSuccess(res, await productService.restore(params.productId, actorFromRequest(req)));
  },

  async remove(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(productIdParamsSchema, req);
    await productService.delete(params.productId, actorFromRequest(req));
    sendSuccess(res, { deleted: true });
  },

  async merge(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(mergeProductRequestSchema, req);
    sendSuccess(res, await productService.merge(params.productId, body.targetId, actorFromRequest(req)));
  },

  async uploadImage(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(uploadProductImageRequestSchema, req);
    if (!req.file) throw AppError.invalidField('image', 'Choose an image to upload');
    const dto = await productService.uploadImage(
      params.productId,
      { file: req.file.buffer, permissionBasis: body.permissionBasis, permissionNotes: body.permissionNotes, sourceUrl: body.sourceUrl },
      actorFromRequest(req),
    );
    sendSuccess(res, dto);
  },

  async removeImage(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(productIdParamsSchema, req);
    sendSuccess(res, await productService.removeImage(params.productId, actorFromRequest(req)));
  },

  async brands(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listBrandsRequestSchema, req);
    sendSuccess(res, await productService.listBrands(query.q));
  },

  /** POST /admin/products/match-preview - what the matcher makes of a listing; saves nothing. */
  async matchPreview(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(matchPreviewRequestSchema, req);
    sendSuccess(res, await productService.matchPreview(body));
  },
};
