/** Machine-readable error codes returned in `error.code` of API error responses. */
export const ErrorCodes = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_JSON: 'INVALID_JSON',
  UNAUTHORIZED: 'UNAUTHORIZED',
  /** Wrong email or password (deliberately does not say which). */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  /** The access token has expired; the client should refresh its session. */
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  /** The refresh token is unknown, expired, revoked or was reused; sign in again. */
  INVALID_SESSION: 'INVALID_SESSION',
  FORBIDDEN: 'FORBIDDEN',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  NOT_FOUND: 'NOT_FOUND',
  ROUTE_NOT_FOUND: 'ROUTE_NOT_FOUND',
  LOCATION_NOT_FOUND: 'LOCATION_NOT_FOUND',
  INVALID_POSTAL_CODE: 'INVALID_POSTAL_CODE',
  POSTAL_CODE_OUTSIDE_CITY: 'POSTAL_CODE_OUTSIDE_CITY',
  CONFLICT: 'CONFLICT',
  /** The new record looks like one that already exists; `error.context.candidates` lists them. */
  POSSIBLE_DUPLICATE: 'POSSIBLE_DUPLICATE',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  RATE_LIMITED: 'RATE_LIMITED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  /** Registration: an account with this email already exists. */
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  /** Password reset: the link is unknown, used or expired. */
  INVALID_RESET_TOKEN: 'INVALID_RESET_TOKEN',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export interface ErrorDetail {
  path?: string;
  message: string;
  code?: string;
}

/**
 * An error that maps directly to an HTTP response.
 * Messages of 4xx errors are shown to clients; 5xx messages are replaced with a generic one.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly details: ErrorDetail[] | undefined;
  /** Structured, client-safe data about a 4xx error (e.g. the records a duplicate resembles). */
  readonly context: Record<string, unknown> | undefined;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    options: { details?: ErrorDetail[]; context?: Record<string, unknown>; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = options.details;
    this.context = options.context;
  }

  get isClientError(): boolean {
    return this.statusCode < 500;
  }

  static badRequest(message: string, details?: ErrorDetail[]): AppError {
    return new AppError(400, ErrorCodes.BAD_REQUEST, message, { details });
  }

  static validation(details: ErrorDetail[], message = 'Request validation failed'): AppError {
    return new AppError(400, ErrorCodes.VALIDATION_ERROR, message, { details });
  }

  /** A business-rule violation tied to one input field, e.g. `body.cityId`. */
  static invalidField(path: string, message: string): AppError {
    return new AppError(400, ErrorCodes.VALIDATION_ERROR, message, { details: [{ path, message }] });
  }

  static notFound(message = 'Resource not found', code: ErrorCode = ErrorCodes.NOT_FOUND, details?: ErrorDetail[]): AppError {
    return new AppError(404, code, message, { details });
  }

  static conflict(message: string): AppError {
    return new AppError(409, ErrorCodes.CONFLICT, message);
  }

  static unauthorized(message = 'Authentication is required', code: ErrorCode = ErrorCodes.UNAUTHORIZED): AppError {
    return new AppError(401, code, message);
  }

  static forbidden(message = 'You do not have permission to perform this action'): AppError {
    return new AppError(403, ErrorCodes.FORBIDDEN, message);
  }

  static internal(cause?: unknown): AppError {
    return new AppError(500, ErrorCodes.INTERNAL_ERROR, 'An unexpected error occurred', { cause });
  }
}
