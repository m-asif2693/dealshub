import { Router } from 'express';
import { publicCache } from '../../middleware/cache-control';
import { cityController } from './city.controller';

export const cityRoutes = Router();

cityRoutes.get('/', publicCache(60), cityController.list);
