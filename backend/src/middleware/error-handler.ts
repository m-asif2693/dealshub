import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { buildErrorBody } from '../utils/api-response';
import { AppError, ErrorCodes } from '../utils/app-error';
import { toErrorDetails } from '../validators/request';

interface BodyParserError {
  type: string;
  status?: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  return typeof err === 'object' && err !== null && typeof (err as { type?: unknown }).type === 'string';
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

/** Maps any thrown value to an AppError with a safe, client-facing message. */
export function normalizeError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) return AppError.validation(toErrorDetails(err));
  if (err instanceof mongoose.Error.CastError) {
    return AppError.badRequest(`Invalid value for "${err.path}"`);
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return AppError.validation(
      Object.values(err.errors).map((error) => ({ path: error.path, message: error.message })),
    );
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return new AppError(413, ErrorCodes.PAYLOAD_TOO_LARGE, 'The file is too large (maximum 2 MB)');
    }
    return AppError.badRequest('The upload could not be processed. Send one image in the expected field.');
  }
  if (isDuplicateKeyError(err)) {
    return AppError.conflict('A record with the same unique value already exists');
  }
  if (isBodyParserError(err)) {
    if (err.type === 'entity.parse.failed') {
      return new AppError(400, ErrorCodes.INVALID_JSON, 'The request body is not valid JSON');
    }
    if (err.type === 'entity.too.large') {
      return new AppError(413, ErrorCodes.PAYLOAD_TOO_LARGE, 'The request body is too large');
    }
    if (err.status && err.status >= 400 && err.status < 500) {
      return AppError.badRequest('The request could not be processed');
    }
  }
  return AppError.internal(err);
}

/** Centralised error handler: logs server errors and returns the standard error envelope. */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  const appError = normalizeError(err);

  if (appError.isClientError) {
    req.log?.debug({ code: appError.code, message: appError.message }, 'Request rejected');
  } else {
    req.log?.error({ err }, 'Unhandled error while processing request');
  }

  if (res.headersSent) {
    next(err);
    return;
  }

  const message = appError.isClientError ? appError.message : 'An unexpected error occurred';
  res
    .status(appError.statusCode)
    .json(
      buildErrorBody(appError.code, message, {
        details: appError.isClientError ? appError.details : undefined,
        context: appError.isClientError ? appError.context : undefined,
        requestId: req.id === undefined ? undefined : String(req.id),
      }),
    );
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, ErrorCodes.ROUTE_NOT_FOUND, `Route ${req.method} ${req.path} was not found`));
};
