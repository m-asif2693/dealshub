/**
 * Shared (server + browser) helpers for the API's response envelope:
 *   { success: true, data, meta? } | { success: false, error: { code, message, details?, context?, requestId? } }
 */

export interface ApiErrorDetail {
  path?: string;
  message: string;
  code?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];
  readonly requestId: string | undefined;
  /** Structured data for specific errors (e.g. duplicate candidates for POSSIBLE_DUPLICATE). */
  readonly context: Record<string, unknown> | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    details: ApiErrorDetail[] = [],
    requestId?: string,
    context?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.context = context;
  }
}

interface SuccessBody {
  success: true;
  data: unknown;
  meta?: Record<string, unknown>;
}

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: ApiErrorDetail[]; context?: Record<string, unknown>; requestId?: string };
}

function isSuccessBody(body: unknown): body is SuccessBody {
  return typeof body === "object" && body !== null && (body as { success?: unknown }).success === true && "data" in body;
}

function isErrorBody(body: unknown): body is ErrorBody {
  if (typeof body !== "object" || body === null || (body as { success?: unknown }).success !== false) return false;
  const error = (body as { error?: unknown }).error;
  return typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string";
}

/** Returns `data` from a success envelope or throws an ApiError describing the failure. */
export async function parseApiResponse<T>(response: Response): Promise<T> {
  return (await parseApiEnvelope<T>(response)).data;
}

/** Like parseApiResponse but also returns `meta` (pagination). */
export async function parseApiEnvelope<T, M = Record<string, unknown>>(response: Response): Promise<{ data: T; meta: M | undefined }> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON (e.g. a proxy error page); handled below.
  }
  if (response.ok && isSuccessBody(body)) return { data: body.data as T, meta: body.meta as M | undefined };
  if (isErrorBody(body)) {
    const { code, message, details, requestId, context } = body.error;
    throw new ApiError(response.status, code, message, details ?? [], requestId, context);
  }
  throw new ApiError(response.status, "UNEXPECTED_RESPONSE", `Unexpected response from the API (HTTP ${response.status})`);
}
