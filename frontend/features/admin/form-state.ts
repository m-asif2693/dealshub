import { ApiError } from "@/lib/api/http";
import type { MatchCandidate } from "@/types/admin";

/** State returned by admin Server Actions to forms using `useActionState`. */
export interface FormState {
  status: "idle" | "success" | "error";
  message?: string;
  /** Errors keyed by form field name. */
  fieldErrors?: Record<string, string>;
  /** Similar catalogue products, when the API answered POSSIBLE_DUPLICATE. */
  duplicates?: MatchCandidate[];
  /** The API asks for an explicit confirmation before saving (e.g. an unusually large discount). */
  confirmationRequired?: "large_discount";
  /** The record that already exists, when the API answered with a conflict. */
  existingId?: string;
}

export const IDLE_FORM_STATE: FormState = { status: "idle" };

/**
 * Maps an API error path ("body.address.postalCode") to a form field name. `fieldMap` maps API
 * paths (without the "body." prefix) to field names; the longest matching prefix wins, and
 * unmapped paths fall back to their first segment.
 */
export function apiPathToField(path: string | undefined, fieldMap: Record<string, string> = {}): string | null {
  if (!path) return null;
  const stripped = path.replace(/^(body|query|params)\./, "");
  const match = Object.keys(fieldMap)
    .filter((key) => stripped === key || stripped.startsWith(`${key}.`))
    .sort((a, b) => b.length - a.length)[0];
  if (match) return fieldMap[match] ?? null;
  return stripped.split(".")[0] || null;
}

/** Turns an API failure into a form state: field errors for validation, a message otherwise. */
export function formErrorFromApi(error: unknown, fieldMap: Record<string, string> = {}): FormState {
  if (error instanceof ApiError) {
    if (error.status === 401) return { status: "error", message: "Your session has expired. Sign in again to continue." };
    if (error.status === 403) return { status: "error", message: "You don't have permission to make this change." };
    if (error.code === "VALIDATION_ERROR" && error.details.length > 0) {
      const fieldErrors: Record<string, string> = {};
      const general: string[] = [];
      for (const detail of error.details) {
        const field = apiPathToField(detail.path, fieldMap);
        if (field) fieldErrors[field] ??= detail.message;
        else general.push(detail.message);
      }
      return { status: "error", message: general[0] ?? "Please correct the highlighted fields.", fieldErrors };
    }
    if (error.status < 500) return { status: "error", message: error.message };
  }
  console.error("Admin action failed", error);
  return { status: "error", message: "Something went wrong. Please try again." };
}

/** The duplicate candidates of a POSSIBLE_DUPLICATE error, or null for any other error. */
export function duplicateCandidates(error: unknown): MatchCandidate[] | null {
  if (!(error instanceof ApiError) || error.code !== "POSSIBLE_DUPLICATE") return null;
  const candidates = error.context?.candidates;
  return Array.isArray(candidates) ? (candidates as MatchCandidate[]) : [];
}

/** Every non-empty value of a repeated form field (checkbox groups). */
export function allTexts(formData: FormData, name: string): string[] {
  return formData
    .getAll(name)
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean);
}

/** Trimmed text from a form field; "" when missing. */
export function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Checkbox value: present ("on") means checked. */
export function checked(formData: FormData, name: string): boolean {
  return formData.get(name) !== null;
}

export function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}
