import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ApiError } from "@/lib/api/http";
import { visitorHeaders } from "@/lib/auth/client-ip";
import { loginPath } from "@/lib/auth/redirects";
import { sessionCookieNames } from "@/lib/auth/session-cookies";
import { serverEnv } from "@/lib/server-env";
import type { CurrentUser, Permission } from "@/types/auth";
import { type ApiRequestOptions, apiRequest } from "./api-client";

/** The visitor's IP and user agent, forwarded to the API for rate limits and audit logs. */
export async function getVisitorHeaders(): Promise<Record<string, string>> {
  return visitorHeaders(await headers(), serverEnv.CLIENT_IP_PROXY_HOPS);
}

export async function getAccessToken(): Promise<string | undefined> {
  return (await cookies()).get(sessionCookieNames().access)?.value || undefined;
}

export async function getRefreshToken(): Promise<string | undefined> {
  return (await cookies()).get(sessionCookieNames().refresh)?.value || undefined;
}

/**
 * The signed-in user (as the API sees them right now), or null. Deduplicated per request.
 * Role and permissions always come from the API, never from a cookie.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const accessToken = await getAccessToken();
  if (!accessToken) return null;
  try {
    const { data } = await apiRequest<CurrentUser>("/users/me", { accessToken, visitor: await getVisitorHeaders() });
    return data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
    throw error;
  }
});

export function can(user: CurrentUser | null, permission: Permission): boolean {
  return !!user?.permissions.includes(permission);
}

/**
 * Calls the API as the signed-in user. Without a valid session the visitor is sent to the
 * sign-in page; the API remains the authority on every permission.
 */
export async function authenticatedApi<T, M = Record<string, unknown>>(
  path: string,
  options: Omit<ApiRequestOptions, "accessToken" | "visitor"> = {},
): Promise<{ data: T; meta: M | undefined }> {
  const accessToken = await getAccessToken();
  if (!accessToken) redirect(loginPath());
  try {
    return await apiRequest<T, M>(path, { ...options, accessToken, visitor: await getVisitorHeaders() });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect(loginPath());
    throw error;
  }
}
