import { Router } from 'express';
import { noStore } from '../../middleware/cache-control';
import { healthController } from './health.controller';

export const healthRoutes = Router();

healthRoutes.use(noStore);
healthRoutes.get('/live', healthController.live);
healthRoutes.get('/ready', healthController.ready);
