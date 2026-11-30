import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/authenticate';
import { noStore } from '../../middleware/cache-control';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { paginationQuerySchema } from '../../utils/pagination';
import { objectIdSchema } from '../../validators/common';
import { optionalTextSchema } from '../../validators/fields';
import { parseRequest } from '../../validators/request';
import { locationChoiceSchema } from '../accounts/account.validation';
import { FAVORITE_TYPES } from '../favorites/favorite.model';
import { favoriteService } from '../favorites/favorite.service';
import { locationService } from '../locations/location.service';
import { locationInputSchema } from '../locations/location.validation';
import { priceTrackingService } from '../price-tracking/price-tracking.service';
import { MAX_STORES_PER_PLAN } from '../shopping-lists/basket-optimizer';
import { shoppingListService } from '../shopping-lists/shopping-list.service';

/**
 * /api/v1/me - the signed-in user's own data (spec 15–17): favourites, price tracking and alerts,
 * shopping lists and the cheapest basket. Every query is scoped to `req.auth.userId`; another
 * user's record answers 404 like a missing one. Never cached.
 */
export const meRoutes = Router();
meRoutes.use(noStore, requireAuth);

function userId(req: Request): string {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth.userId;
}

const priceSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z.string().trim().regex(/^\d{1,6}(\.\d{1,2})?$/, 'Enter a price like 3.50').nullable(),
);
const quantitySchema = z.coerce.number({ error: 'Enter a quantity' }).positive('Use a quantity above zero').max(999, 'Use a quantity up to 999');

// ---------------------------------------------------------------- favourites

meRoutes.get('/favorites', async (req: Request, res: Response) => {
  const { query } = parseRequest(z.object({ query: locationInputSchema }), req);
  sendSuccess(res, await favoriteService.list(userId(req), await locationService.resolve(query)));
});

meRoutes.get('/favorites/ids', async (req: Request, res: Response) => {
  sendSuccess(res, await favoriteService.ids(userId(req)));
});

meRoutes.post('/favorites', async (req: Request, res: Response) => {
  const { body } = parseRequest(z.object({ body: z.object({ type: z.enum(FAVORITE_TYPES), id: objectIdSchema }).strict() }), req);
  sendSuccess(res, await favoriteService.add(userId(req), body), { statusCode: 201 });
});

meRoutes.delete('/favorites/:type/:id', async (req: Request, res: Response) => {
  const { params } = parseRequest(z.object({ params: z.object({ type: z.enum(['products', 'stores']), id: objectIdSchema }) }), req);
  sendSuccess(res, await favoriteService.remove(userId(req), { type: params.type === 'products' ? 'product' : 'store', id: params.id }));
});

// ---------------------------------------------------------------- price tracking

meRoutes.get('/price-trackings', async (req: Request, res: Response) => {
  const { items, unreadAlerts } = await priceTrackingService.list(userId(req));
  sendSuccess(res, items, { meta: { unreadAlerts } });
});

/** GET /me/price-trackings/lookup?productId&country&region&city - the tracking shown on a product page. */
meRoutes.get('/price-trackings/lookup', async (req: Request, res: Response) => {
  const { query } = parseRequest(z.object({ query: locationInputSchema.extend({ productId: objectIdSchema }) }), req);
  sendSuccess(res, await priceTrackingService.find(userId(req), query.productId, await locationService.resolve(query)));
});

meRoutes.post('/price-trackings', async (req: Request, res: Response) => {
  const { body } = parseRequest(
    z.object({ body: z.object({ productId: objectIdSchema, location: locationChoiceSchema, targetPrice: priceSchema.optional() }).strict() }),
    req,
  );
  const location = await locationService.resolve(body.location);
  sendSuccess(res, await priceTrackingService.track(userId(req), { productId: body.productId, targetPrice: body.targetPrice }, location), { statusCode: 201 });
});

meRoutes.patch('/price-trackings/:id', async (req: Request, res: Response) => {
  const { params, body } = parseRequest(
    z.object({
      params: z.object({ id: objectIdSchema }),
      body: z
        .object({ targetPrice: priceSchema.optional(), enabled: z.boolean().optional() })
        .strict()
        .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update' }),
    }),
    req,
  );
  sendSuccess(res, await priceTrackingService.update(userId(req), params.id, body));
});

meRoutes.delete('/price-trackings/:id', async (req: Request, res: Response) => {
  const { params } = parseRequest(z.object({ params: z.object({ id: objectIdSchema }) }), req);
  await priceTrackingService.remove(userId(req), params.id);
  sendSuccess(res, { deleted: true });
});

meRoutes.get('/price-alerts', async (req: Request, res: Response) => {
  const { query } = parseRequest(z.object({ query: paginationQuerySchema }), req);
  const { items, meta, unread } = await priceTrackingService.alerts(userId(req), query.page, query.pageSize);
  sendSuccess(res, items, { meta: { ...meta, unread } });
});

meRoutes.post('/price-alerts/read', async (req: Request, res: Response) => {
  sendSuccess(res, await priceTrackingService.markAlertsRead(userId(req)));
});

// ---------------------------------------------------------------- shopping lists

const listNameSchema = z.string({ error: 'Name the list' }).trim().min(1, 'Name the list').max(80, 'Use at most 80 characters');
const listParams = z.object({ id: objectIdSchema });
const itemParams = z.object({ id: objectIdSchema, itemId: objectIdSchema });
const itemFields = {
  quantity: quantitySchema,
  unit: optionalTextSchema(20),
  notes: optionalTextSchema(300),
  preferredBrand: optionalTextSchema(80),
};

meRoutes.get('/shopping-lists', async (req: Request, res: Response) => {
  sendSuccess(res, await shoppingListService.list(userId(req)));
});

meRoutes.post('/shopping-lists', async (req: Request, res: Response) => {
  const { body } = parseRequest(z.object({ body: z.object({ name: listNameSchema, location: locationChoiceSchema }).strict() }), req);
  sendSuccess(res, await shoppingListService.create(userId(req), body.name, await locationService.resolve(body.location)), { statusCode: 201 });
});

meRoutes.get('/shopping-lists/:id', async (req: Request, res: Response) => {
  const { params } = parseRequest(z.object({ params: listParams }), req);
  sendSuccess(res, await shoppingListService.get(userId(req), params.id));
});

meRoutes.patch('/shopping-lists/:id', async (req: Request, res: Response) => {
  const { params, body } = parseRequest(
    z.object({
      params: listParams,
      body: z
        .object({ name: listNameSchema.optional(), location: locationChoiceSchema.optional() })
        .strict()
        .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update' }),
    }),
    req,
  );
  const location = body.location ? await locationService.resolve(body.location) : undefined;
  sendSuccess(res, await shoppingListService.update(userId(req), params.id, { name: body.name, location }));
});

meRoutes.delete('/shopping-lists/:id', async (req: Request, res: Response) => {
  const { params } = parseRequest(z.object({ params: listParams }), req);
  await shoppingListService.remove(userId(req), params.id);
  sendSuccess(res, { deleted: true });
});

meRoutes.post('/shopping-lists/:id/items', async (req: Request, res: Response) => {
  const { params, body } = parseRequest(
    z.object({
      params: listParams,
      body: z
        .object({
          productId: objectIdSchema.optional(),
          customName: optionalTextSchema(120).optional(),
          quantity: itemFields.quantity.optional(),
          unit: itemFields.unit.optional(),
          notes: itemFields.notes.optional(),
          preferredBrand: itemFields.preferredBrand.optional(),
        })
        .strict()
        .refine((value) => !!value.productId !== !!value.customName, { message: 'Choose a catalogue product or name a custom item', path: ['customName'] }),
    }),
    req,
  );
  sendSuccess(res, await shoppingListService.addItem(userId(req), params.id, body), { statusCode: 201 });
});

meRoutes.patch('/shopping-lists/:id/items/:itemId', async (req: Request, res: Response) => {
  const { params, body } = parseRequest(
    z.object({
      params: itemParams,
      body: z
        .object({
          customName: optionalTextSchema(120).optional(),
          quantity: itemFields.quantity.optional(),
          unit: itemFields.unit.optional(),
          notes: itemFields.notes.optional(),
          preferredBrand: itemFields.preferredBrand.optional(),
          purchased: z.boolean().optional(),
        })
        .strict()
        .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update' }),
    }),
    req,
  );
  sendSuccess(res, await shoppingListService.updateItem(userId(req), params.id, params.itemId, body));
});

meRoutes.delete('/shopping-lists/:id/items/:itemId', async (req: Request, res: Response) => {
  const { params } = parseRequest(z.object({ params: itemParams }), req);
  sendSuccess(res, await shoppingListService.removeItem(userId(req), params.id, params.itemId));
});

/** GET /me/shopping-lists/:id/basket?maxStores&preferredStores&minCoverage - the cheapest basket (spec 17). */
meRoutes.get('/shopping-lists/:id/basket', async (req: Request, res: Response) => {
  const { params, query } = parseRequest(
    z.object({
      params: listParams,
      query: z.object({
        maxStores: z.coerce.number().int().min(1).max(MAX_STORES_PER_PLAN).default(2),
        preferredStores: z
          .string()
          .optional()
          .transform((value) => (value ? value.split(',').filter(Boolean) : []))
          .pipe(z.array(objectIdSchema).max(20)),
        minCoverage: z.coerce.number().int().min(0).max(100).default(0),
      }),
    }),
    req,
  );
  sendSuccess(
    res,
    await shoppingListService.basket(userId(req), params.id, { maxStores: query.maxStores, preferredStoreIds: query.preferredStores, minCoveragePercent: query.minCoverage }),
  );
});
