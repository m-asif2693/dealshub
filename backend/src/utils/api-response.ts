import type { Response } from 'express';
import type { ErrorDetail } from './app-error';

/**
 * Every endpoint responds with one of two envelopes:
 *   success: { success: true,  data, meta? }
 *   failure: { success: false, error: { code, message, details?, context?, requestId? } }
 */
export interface ApiSuccessBody<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ErrorDetail[];
    /** Structured data for specific errors, e.g. duplicate candidates for POSSIBLE_DUPLICATE. */
    context?: Record<string, unknown>;
    requestId?: string;
  };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  options: { statusCode?: number; meta?: Record<string, unknown> } = {},
): void {
  const body: ApiSuccessBody<T> = { success: true, data };
  if (options.meta) body.meta = options.meta;
  res.status(options.statusCode ?? 200).json(body);
}

export function buildErrorBody(
  code: string,
  message: string,
  extras: { details?: ErrorDetail[]; context?: Record<string, unknown>; requestId?: string } = {},
): ApiErrorBody {
  const error: ApiErrorBody['error'] = { code, message };
  if (extras.details && extras.details.length > 0) error.details = extras.details;
  if (extras.context) error.context = extras.context;
  if (extras.requestId) error.requestId = extras.requestId;
  return { success: false, error };
}
