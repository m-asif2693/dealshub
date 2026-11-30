import "server-only";
import { parseApiEnvelope, parseApiResponse } from "@/lib/api/http";
import { serverEnv } from "@/lib/server-env";

const REQUEST_TIMEOUT_MS = 10_000;

type QueryValue = string | number | boolean | undefined | null;

function buildUrl(path: string, query: Record<string, QueryValue> = {}): URL {
  const url = new URL(`/api/v1${path}`, serverEnv.API_INTERNAL_URL);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  return url;
}

function baseHeaders(): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json" };
  // Exempts our server-to-server calls from per-IP limits. Grants no user privileges.
  if (serverEnv.INTERNAL_API_KEY) headers["x-internal-api-key"] = serverEnv.INTERNAL_API_KEY;
  return headers;
}

/**
 * Server-side GET against the Express API (`/api/v1` + path) for public data.
 * Safe inside `use cache` functions: it depends on nothing from the incoming request.
 */
export async function apiGet<T>(path: string, query: Record<string, QueryValue> = {}): Promise<T> {
  const response = await fetch(buildUrl(path, query), { headers: baseHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return parseApiResponse<T>(response);
}

/** Like apiGet, but also returns pagination metadata. */
export async function apiGetPage<T, M>(path: string, query: Record<string, QueryValue> = {}): Promise<{ data: T; meta: M | undefined }> {
  const response = await fetch(buildUrl(path, query), { headers: baseHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return parseApiEnvelope<T, M>(response);
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: Record<string, QueryValue>;
  /** JSON request body. */
  json?: unknown;
  /** Multipart request body (file uploads). */
  formData?: FormData;
  /** The signed-in user's access token, sent as a Bearer token. */
  accessToken?: string;
  /** The visitor's IP and user agent (see lib/auth/client-ip.ts). */
  visitor?: Record<string, string>;
}

/**
 * Authenticated or state-changing calls made on a visitor's behalf (sign-in, admin pages and
 * Server Actions). Never cached. Throws ApiError for error responses.
 */
export async function apiRequest<T, M = Record<string, unknown>>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<{ data: T; meta: M | undefined }> {
  const headers: Record<string, string> = { ...baseHeaders(), ...options.visitor };
  if (options.accessToken) headers.authorization = `Bearer ${options.accessToken}`;
  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  const response = await fetch(buildUrl(path, options.query), {
    method: options.method ?? "GET",
    headers,
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return parseApiEnvelope<T, M>(response);
}
