import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { publicCache } from '../../middleware/cache-control';
import { sendSuccess } from '../../utils/api-response';
import { slugSchema } from '../../validators/common';
import { parseRequest } from '../../validators/request';
import { locationService } from '../locations/location.service';
import { locationInputSchema } from '../locations/location.validation';
import { compareService, MAX_COMPARED_PRODUCTS } from './compare.service';

/** GET /compare?country&region&city&products=slug1,slug2 - up to four products side by side (spec 13). */
export const compareRoutes = Router();
compareRoutes.get('/', publicCache(60), async (req: Request, res: Response) => {
  const { query } = parseRequest(
    z.object({
      query: locationInputSchema.extend({
        products: z
          .string({ error: 'Choose the products to compare' })
          .transform((value) => value.split(',').map((slug) => slug.trim()).filter(Boolean))
          .pipe(z.array(slugSchema).min(1, 'Choose at least one product').max(MAX_COMPARED_PRODUCTS, `Compare at most ${MAX_COMPARED_PRODUCTS} products`)),
      }),
    }),
    req,
  );
  const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
  sendSuccess(res, await compareService.compare(location, query.products));
});
