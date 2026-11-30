import { Router } from 'express';
import { AppError } from '../../utils/app-error';
import { getStorage, isValidMediaKey, LocalStorageDriver } from './storage';

/**
 * Serves locally stored media (retailer logos) when STORAGE_DRIVER=local. With S3 the files are
 * served by the bucket/CDN at MEDIA_PUBLIC_BASE_URL and this route answers 404.
 */
export const mediaRoutes = Router();

mediaRoutes.get('/:folder/:file', (req, res, next) => {
  const storage = getStorage();
  const key = `${req.params.folder}/${req.params.file}`;
  if (!(storage instanceof LocalStorageDriver) || !isValidMediaKey(key)) {
    throw AppError.notFound('File not found');
  }
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(storage.absolutePath(key), { dotfiles: 'deny' }, (err) => {
    if (err && !res.headersSent) next(AppError.notFound('File not found'));
  });
});
