import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { locationService } from '../locations/location.service';
import { categoryService } from './category.service';
import {
  categoryIdParamsSchema,
  createCategoryRequestSchema,
  getCategoryRequestSchema,
  listCategoriesRequestSchema,
  moveCategoryRequestSchema,
  updateCategoryRequestSchema,
  uploadCategoryImageRequestSchema,
} from './category.validation';

export const categoryController = {
  /** GET /categories?country&region&city - visible categories with product counts. */
  async list(req: Request, res: Response): Promise<void> {
    const { query } = parseRequest(listCategoriesRequestSchema, req);
    const location = await locationService.resolve(query);
    sendSuccess(res, await categoryService.listForLocation(location));
  },

  /** GET /categories/:categorySlug?country&region&city */
  async get(req: Request, res: Response): Promise<void> {
    const { params, query } = parseRequest(getCategoryRequestSchema, req);
    const location = await locationService.resolve(query);
    sendSuccess(res, await categoryService.getPublic(location, params.categorySlug));
  },
};

export const adminCategoryController = {
  async tree(_req: Request, res: Response): Promise<void> {
    sendSuccess(res, await categoryService.getTree());
  },

  async get(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(categoryIdParamsSchema, req);
    sendSuccess(res, await categoryService.getAdmin(params.categoryId));
  },

  async create(req: Request, res: Response): Promise<void> {
    const { body } = parseRequest(createCategoryRequestSchema, req);
    sendSuccess(res, await categoryService.create(body, actorFromRequest(req)), { statusCode: 201 });
  },

  async update(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(updateCategoryRequestSchema, req);
    sendSuccess(res, await categoryService.update(params.categoryId, body, actorFromRequest(req)));
  },

  async move(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(moveCategoryRequestSchema, req);
    sendSuccess(res, await categoryService.move(params.categoryId, body.direction, actorFromRequest(req)));
  },

  async remove(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(categoryIdParamsSchema, req);
    await categoryService.delete(params.categoryId, actorFromRequest(req));
    sendSuccess(res, { deleted: true });
  },

  async uploadImage(req: Request, res: Response): Promise<void> {
    const { params, body } = parseRequest(uploadCategoryImageRequestSchema, req);
    if (!req.file) throw AppError.invalidField('image', 'Choose an image to upload');
    const dto = await categoryService.uploadImage(
      params.categoryId,
      { file: req.file.buffer, permissionBasis: body.permissionBasis, permissionNotes: body.permissionNotes, sourceUrl: body.sourceUrl },
      actorFromRequest(req),
    );
    sendSuccess(res, dto);
  },

  async removeImage(req: Request, res: Response): Promise<void> {
    const { params } = parseRequest(categoryIdParamsSchema, req);
    sendSuccess(res, await categoryService.removeImage(params.categoryId, actorFromRequest(req)));
  },
};
