import type { RequestHandler } from 'express';
import multer from 'multer';
import { LOGO_MAX_UPLOAD_BYTES } from '../modules/media/image';
import { AppError, ErrorCodes } from '../utils/app-error';

function formatMegabytes(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

/**
 * Parses a multipart form with exactly one image file held in memory (never written to disk
 * unprocessed). Limits are enforced while streaming, so oversized uploads are cut off early.
 * Mount AFTER authentication and permission checks so anonymous clients cannot make the API
 * buffer files.
 */
export function singleImageUpload(fieldName: string, maxBytes: number = LOGO_MAX_UPLOAD_BYTES): RequestHandler {
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 10, fieldSize: 4 * 1024, parts: 12 },
  }).single(fieldName);

  return (req, res, next) => {
    parse(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        next(new AppError(413, ErrorCodes.PAYLOAD_TOO_LARGE, `The file is too large (maximum ${formatMegabytes(maxBytes)})`));
        return;
      }
      next(err);
    });
  };
}
