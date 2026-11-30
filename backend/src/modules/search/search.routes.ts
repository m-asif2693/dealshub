import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { publicCache } from '../../middleware/cache-control';
import { sendSuccess } from '../../utils/api-response';
import { paginationQuerySchema } from '../../utils/pagination';
import { parseRequest } from '../../validators/request';
import { locationService } from '../locations/location.service';
import { locationInputSchema } from '../locations/location.validation';
import { searchService } from './search.service';

const searchRequestSchema = z.object({
  query: locationInputSchema
    .extend(paginationQuerySchema.shape)
    .extend({ q: z.string().trim().min(1, 'Type something to search for').max(100) }),
});

const suggestRequestSchema = z.object({
  query: locationInputSchema.extend({ q: z.string().trim().max(100).default('') }),
});

/** Location-aware search (spec 14). Results never include another country's products. */
export const searchRoutes = Router();

searchRoutes.get('/', publicCache(60), async (req: Request, res: Response) => {
  const { query } = parseRequest(searchRequestSchema, req);
  const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
  const { result, meta } = await searchService.search(location, query.q, query.page, query.pageSize);
  sendSuccess(res, result, { meta: { ...meta } });
});

searchRoutes.get('/suggest', publicCache(60), async (req: Request, res: Response) => {
  const { query } = parseRequest(suggestRequestSchema, req);
  const location = await locationService.resolve({ country: query.country, region: query.region, city: query.city });
  sendSuccess(res, await searchService.suggest(location, query.q));
});
