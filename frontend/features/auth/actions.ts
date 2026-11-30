"use server";

import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { formErrorFromApi, type FormState } from "@/features/admin/form-state";
import { ApiError } from "@/lib/api/http";
import { safeNextPath } from "@/lib/auth/redirects";
import { clearSessionCookies, type SessionTokens, writeSessionCookies } from "@/lib/auth/session-cookies";
import { apiRequest } from "@/services/server/api-client";
import { authenticatedApi, getAccessToken, getRefreshToken, getVisitorHeaders } from "@/services/server/session";
import type { CurrentUser } from "@/types/auth";

export interface LoginState {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: { email?: string; password?: string };
  /** Echoed back so the form keeps what the user typed (never the password). */
  email?: string;
}

const loginSchema = z.object({
  email: z.string().trim().min(1, "Enter your email address").max(254).pipe(z.email("Enter a valid email address")),
  password: z.string().min(1, "Enter your password").max(256),
});

/** Signs in and stores the session in httpOnly cookies on this site. */
export async function loginAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const raw = { email: formData.get("email"), password: formData.get("password") };
  const email = typeof raw.email === "string" ? raw.email.trim() : "";
  const parsed = loginSchema.safeParse({ email, password: typeof raw.password === "string" ? raw.password : "" });
  if (!parsed.success) {
    const fieldErrors: LoginState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as "email" | "password";
      fieldErrors[field] ??= issue.message;
    }
    return { status: "error", fieldErrors, email };
  }

  let result: { user: CurrentUser; session: SessionTokens };
  try {
    ({ data: result } = await apiRequest<{ user: CurrentUser; session: SessionTokens }>("/auth/login", {
      method: "POST",
      json: parsed.data,
      visitor: await getVisitorHeaders(),
    }));
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "INVALID_CREDENTIALS") return { status: "error", message: "Email or password is incorrect.", email };
      if (error.code === "RATE_LIMITED" || error.code === "ACCOUNT_SUSPENDED") {
        return { status: "error", message: error.message, email };
      }
      if (error.code === "VALIDATION_ERROR") return { status: "error", message: "Check your email address and password.", email };
    }
    console.error("Sign-in failed", error);
    return { status: "error", message: "We couldn't sign you in right now. Please try again.", email };
  }

  writeSessionCookies(await cookies(), result.session);
  if (result.user.permissions.includes("admin:access")) redirect(safeNextPath(formData.get("next")));
  // Shoppers: a same-site destination outside the admin area, else their city, else the home page.
  const fallback = result.user.location?.path ?? "/";
  const destination = safeNextPath(formData.get("next"), fallback);
  redirect(destination.startsWith("/admin") ? fallback : destination);
}

/** Ends the current session on the API (best effort) and always clears the cookies. */
export async function logoutAction(): Promise<void> {
  const accessToken = await getAccessToken();
  const refreshToken = await getRefreshToken();
  try {
    await apiRequest("/auth/logout", {
      method: "POST",
      json: refreshToken ? { refreshToken } : {},
      ...(accessToken ? { accessToken } : {}),
      visitor: await getVisitorHeaders(),
    });
  } catch (error) {
    console.error("Sign-out could not reach the API; clearing the session locally", error);
  }
  clearSessionCookies(await cookies());
  redirect("/login?signedOut=1");
}

/** Signs the user out on every device. */
export async function logoutEverywhereAction(): Promise<FormState> {
  try {
    await authenticatedApi("/auth/logout-all", { method: "POST" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  clearSessionCookies(await cookies());
  redirect("/login?signedOut=1");
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z.string().min(1, "Enter a new password"),
    confirmPassword: z.string().min(1, "Repeat the new password"),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "The new passwords do not match",
  });

export async function changePasswordAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const parsed = passwordSchema.safeParse({
    currentPassword: formData.get("currentPassword") ?? "",
    newPassword: formData.get("newPassword") ?? "",
    confirmPassword: formData.get("confirmPassword") ?? "",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { status: "error", fieldErrors };
  }
  try {
    const { data } = await authenticatedApi<{ otherSessionsRevoked: number }>("/users/me/password", {
      method: "PUT",
      json: { currentPassword: parsed.data.currentPassword, newPassword: parsed.data.newPassword },
    });
    const others = data.otherSessionsRevoked;
    return {
      status: "success",
      message:
        others > 0
          ? `Password changed. ${others} other session${others === 1 ? " was" : "s were"} signed out.`
          : "Password changed.",
    };
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
}
