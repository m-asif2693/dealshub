import { Router } from 'express';
import { publicCache } from '../../middleware/cache-control';
import { regionController } from './region.controller';

export const regionRoutes = Router();

regionRoutes.get('/', publicCache(60), regionController.list);
