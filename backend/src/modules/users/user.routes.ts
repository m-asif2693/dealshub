import { Router } from 'express';
import { requireAuth } from '../../middleware/authenticate';
import { noStore } from '../../middleware/cache-control';
import { userController } from './user.controller';

export const userRoutes = Router();

userRoutes.use(noStore, requireAuth);
userRoutes.get('/me', userController.me);
userRoutes.put('/me/password', userController.changePassword);
