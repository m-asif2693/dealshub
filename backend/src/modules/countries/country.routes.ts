import { Router } from 'express';
import { publicCache } from '../../middleware/cache-control';
import { countryController } from './country.controller';

export const countryRoutes = Router();

countryRoutes.get('/', publicCache(60), countryController.list);
countryRoutes.get('/:countrySlug', publicCache(60), countryController.getBySlug);
