"use server";

import { refresh, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { CATALOGUE_CACHE_TAG } from "@/services/server/catalogue-service";
import { DEALS_CACHE_TAG } from "@/services/server/deal-service";
import { authenticatedApi } from "@/services/server/session";
import type { AdminSource, SyncRun } from "@/types/sources";
import { checked, formErrorFromApi, type FormState, isObjectId, text } from "./form-state";
import { SCHEDULE_PRESETS } from "./source-form";

/**
 * Data sources, their permission records, collection runs, listing decisions and brand aliases.
 * The API checks every rule and every permission again (only super admins decide permissions).
 */

const UNKNOWN: FormState = { status: "error", message: "This source could not be identified. Reload the page." };

function sourceId(formData: FormData): string | null {
  const id = text(formData, "sourceId");
  return isObjectId(id) ? id : null;
}

function readSourceForm(formData: FormData, creating: boolean): Record<string, unknown> {
  const preset = text(formData, "schedulePreset");
  const cron = preset === "custom" ? text(formData, "scheduleCron") : (SCHEDULE_PRESETS[preset]?.cron ?? "");
  const method = text(formData, "collectionMethod");
  const payload: Record<string, unknown> = {
    name: text(formData, "name"),
    collectionMethod: method,
    adapterKey: method === "manual" ? null : text(formData, "adapterKey") || null,
    endpointUrl: text(formData, "endpointUrl") || null,
    requestsPerMinute: text(formData, "requestsPerMinute") || "6",
    schedule: cron ? { cron, timezone: text(formData, "scheduleTimezone") || "America/Toronto" } : null,
    staleAfterHours: text(formData, "staleAfterHours") || "48",
    notes: text(formData, "notes") || null,
  };
  if (creating) payload.retailerId = text(formData, "retailerId");
  // Only super admins see this field; the API refuses it from anyone else.
  if (formData.has("publishWithoutReviewShown")) payload.publishWithoutReview = checked(formData, "publishWithoutReview");
  return payload;
}

export async function createSourceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  let created: AdminSource;
  try {
    ({ data: created } = await authenticatedApi<AdminSource>("/admin/sources", { method: "POST", json: readSourceForm(formData, true) }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { "schedule.cron": "scheduleCron", "schedule.timezone": "scheduleTimezone", schedule: "scheduleCron" });
  }
  redirect(`/admin/sources/${created.id}?created=1`);
}

export async function updateSourceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = sourceId(formData);
  if (!id) return UNKNOWN;
  let saved: AdminSource;
  try {
    ({ data: saved } = await authenticatedApi<AdminSource>(`/admin/sources/${id}`, { method: "PATCH", json: readSourceForm(formData, false) }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { "schedule.cron": "scheduleCron", "schedule.timezone": "scheduleTimezone", schedule: "scheduleCron" });
  }
  refresh();
  return {
    status: "success",
    message:
      saved.permission.status === "pending" && !saved.enabled
        ? "Source saved. Its collection method or address changed, so its permission must be reviewed again."
        : "Source saved.",
  };
}

/** A super admin's decision on the permission record. */
export async function decidePermissionAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = sourceId(formData);
  if (!id) return UNKNOWN;
  const status = text(formData, "decision");
  try {
    await authenticatedApi(`/admin/sources/${id}/permission`, {
      method: "POST",
      json: {
        status,
        automatedCollectionAllowed: checked(formData, "automatedCollectionAllowed"),
        redistributionAllowed: checked(formData, "redistributionAllowed"),
        historicalAccessAllowed: checked(formData, "historicalAccessAllowed"),
        termsUrl: text(formData, "termsUrl") || null,
        termsReviewedAt: text(formData, "termsReviewedAt") || null,
        robotsTxtReviewedAt: text(formData, "robotsTxtReviewedAt") || null,
        accessRestrictions: checked(formData, "accessRestrictions"),
        evidence: text(formData, "evidence") || null,
        notes: text(formData, "notes") || null,
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  redirect(`/admin/sources/${id}?decision=${encodeURIComponent(status)}`);
}

async function sourceCommand(formData: FormData, path: string, success: string): Promise<FormState> {
  const id = sourceId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/sources/${id}/${path}`, { method: "POST" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  redirect(`/admin/sources/${id}?done=${success}`);
}

export async function enableSourceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return sourceCommand(formData, "enable", "enabled");
}

export async function disableSourceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return sourceCommand(formData, "disable", "disabled");
}

/** "Collect now": queues a run for the collectors. */
export async function runSourceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = sourceId(formData);
  if (!id) return UNKNOWN;
  let run: SyncRun;
  try {
    ({ data: run } = await authenticatedApi<SyncRun>(`/admin/sources/${id}/runs`, { method: "POST" }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  redirect(`/admin/sync-runs/${run.id}?queued=1`);
}

export async function deleteSourceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = sourceId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/sources/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  redirect("/admin/sources?deleted=1");
}

/** A reviewer's decision on a collected listing: link, create a product (admins) or set aside. */
export async function resolveListingAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, "reviewId");
  if (!isObjectId(id)) return { status: "error", message: "This listing could not be identified. Reload the page." };
  const decision = text(formData, "decision");
  const body: Record<string, unknown> = { decision, note: text(formData, "note") || null };
  if (decision === "link") body.productId = text(formData, "productId");
  if (decision === "create") {
    body.product = {
      name: text(formData, "name"),
      brand: text(formData, "brand") || null,
      size: text(formData, "size") || null,
      categoryId: text(formData, "categoryId"),
    };
  }
  try {
    await authenticatedApi(`/admin/listing-reviews/${id}/resolve`, { method: "POST", json: body });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { "product.name": "name", "product.brand": "brand", "product.size": "size", "product.categoryId": "categoryId" });
  }
  updateTag(DEALS_CACHE_TAG);
  if (decision === "create") updateTag(CATALOGUE_CACHE_TAG);
  redirect(`/admin/matching/listings/${id}?decided=${encodeURIComponent(decision)}`);
}

export async function createBrandAliasAction(_previous: FormState, formData: FormData): Promise<FormState> {
  try {
    await authenticatedApi("/admin/brand-aliases", { method: "POST", json: { alias: text(formData, "alias"), brand: text(formData, "brand") } });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  refresh();
  return { status: "success", message: "Alias saved. Listings with this spelling now match the brand." };
}

export async function deleteBrandAliasAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, "aliasId");
  if (!isObjectId(id)) return { status: "error", message: "This alias could not be identified. Reload the page." };
  try {
    await authenticatedApi(`/admin/brand-aliases/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  refresh();
  return { status: "success", message: "Alias removed." };
}
