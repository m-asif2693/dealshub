import { Router } from 'express';
import { noStore, publicCache } from '../../middleware/cache-control';
import { requireLocation } from '../../middleware/require-location';
import { locationController } from './location.controller';

export const locationRoutes = Router();

// The response may echo a user's postal code, so it is never cached by shared caches.
locationRoutes.get('/resolve', noStore, requireLocation('query'), locationController.resolve);
locationRoutes.get('/tree', publicCache(60), locationController.tree);
