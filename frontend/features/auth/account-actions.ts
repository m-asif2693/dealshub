"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { formErrorFromApi, type FormState, text } from "@/features/admin/form-state";
import { parseCityChoice, writeLocationCookie } from "@/features/location/write-location-cookie";
import { ApiError } from "@/lib/api/http";
import { safeNextPath } from "@/lib/auth/redirects";
import { type SessionTokens, writeSessionCookies } from "@/lib/auth/session-cookies";
import { apiRequest } from "@/services/server/api-client";
import { getVisitorHeaders } from "@/services/server/session";
import type { CurrentUser } from "@/types/auth";

/**
 * Shopper accounts: registration and password reset. The API validates everything (password
 * policy, location, rate limits); these actions shape requests and store the session cookies.
 */

/** Where a shopper goes after signing in: a same-site `next`, else their city, else the home page. */
function shopperDestination(user: CurrentUser, next: FormDataEntryValue | null): string {
  const fallback = user.location?.path ?? "/";
  const destination = safeNextPath(next, fallback);
  return destination.startsWith("/admin") ? fallback : destination;
}

export async function registerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const city = parseCityChoice(formData.get("city"));
  const password = typeof formData.get("password") === "string" ? (formData.get("password") as string) : "";
  const confirm = typeof formData.get("confirmPassword") === "string" ? (formData.get("confirmPassword") as string) : "";
  const fieldErrors: Record<string, string> = {};
  if (!text(formData, "name")) fieldErrors.name = "Enter your name";
  if (!text(formData, "email")) fieldErrors.email = "Enter your email address";
  if (!password) fieldErrors.password = "Choose a password";
  else if (password !== confirm) fieldErrors.confirmPassword = "The passwords do not match";
  if (!city) fieldErrors.city = "Choose your city";
  if (Object.keys(fieldErrors).length > 0 || !city) return { status: "error", fieldErrors };

  let result: { user: CurrentUser; session: SessionTokens };
  try {
    ({ data: result } = await apiRequest<{ user: CurrentUser; session: SessionTokens }>("/auth/register", {
      method: "POST",
      json: {
        name: text(formData, "name"),
        email: text(formData, "email"),
        password,
        location: { ...city, ...(text(formData, "postalCode") ? { postalCode: text(formData, "postalCode") } : {}) },
      },
      visitor: await getVisitorHeaders(),
    }));
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "EMAIL_TAKEN") return { status: "error", message: error.message, fieldErrors: { email: "An account already uses this email" } };
      if (error.code === "POSTAL_CODE_OUTSIDE_CITY" || error.code === "INVALID_POSTAL_CODE") return { status: "error", fieldErrors: { postalCode: error.message } };
      if (error.code === "LOCATION_NOT_FOUND") return { status: "error", fieldErrors: { city: "This city isn't available. Choose another one." } };
    }
    return formErrorFromApi(error, { "location.postalCode": "postalCode", location: "city" });
  }
  const store = await cookies();
  writeSessionCookies(store, result.session);
  if (result.user.location) {
    writeLocationCookie(store, { country: result.user.location.country.slug, region: result.user.location.region.slug, city: result.user.location.city.slug, postalCode: result.user.location.postalCode });
  }
  redirect(`${shopperDestination(result.user, formData.get("next"))}${formData.get("next") ? "" : "?welcome=1"}`);
}

export async function requestPasswordResetAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const email = text(formData, "email");
  if (!email) return { status: "error", fieldErrors: { email: "Enter your email address" } };
  try {
    await apiRequest("/auth/password-reset/request", { method: "POST", json: { email }, visitor: await getVisitorHeaders() });
  } catch (error) {
    if (error instanceof ApiError && error.code === "SERVICE_UNAVAILABLE") {
      return { status: "error", message: "Password reset by email isn't available right now. Please try again later." };
    }
    return formErrorFromApi(error);
  }
  // The same answer whether or not the address has an account.
  return { status: "success", message: `If an account uses ${email}, we've sent it a link to reset the password. The link works once, for a limited time.` };
}

export async function resetPasswordAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const token = text(formData, "token");
  const newPassword = typeof formData.get("newPassword") === "string" ? (formData.get("newPassword") as string) : "";
  const confirm = typeof formData.get("confirmPassword") === "string" ? (formData.get("confirmPassword") as string) : "";
  if (!newPassword) return { status: "error", fieldErrors: { newPassword: "Choose a new password" } };
  if (newPassword !== confirm) return { status: "error", fieldErrors: { confirmPassword: "The passwords do not match" } };
  try {
    await apiRequest("/auth/password-reset/confirm", { method: "POST", json: { token, newPassword }, visitor: await getVisitorHeaders() });
  } catch (error) {
    if (error instanceof ApiError && error.code === "INVALID_RESET_TOKEN") return { status: "error", message: error.message };
    return formErrorFromApi(error);
  }
  redirect("/login?reset=1");
}
