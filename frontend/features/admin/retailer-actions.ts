"use server";

import { refresh, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { authenticatedApi } from "@/services/server/session";
import { STORES_CACHE_TAG } from "@/services/server/store-service";
import { DEALS_CACHE_TAG } from "@/services/server/deal-service";
import type { AdminRetailer } from "@/types/admin";
import { checked, formErrorFromApi, type FormState, isObjectId, text } from "./form-state";

/**
 * Retailer mutations. Each action re-authorises through the API (it never trusts the form) and
 * expires the public store pages' cache so changes show up immediately.
 */

function readRetailerForm(formData: FormData): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: text(formData, "name"),
    countryCode: text(formData, "countryCode"),
    description: text(formData, "description"),
    websiteUrl: text(formData, "websiteUrl"),
    officialFlyerUrl: text(formData, "officialFlyerUrl"),
    integrationNotes: text(formData, "integrationNotes"),
    enabled: checked(formData, "enabled"),
  };
  const slug = text(formData, "slug");
  if (slug) payload.slug = slug;
  // Statuses set by the system (approved/integrated) are shown read-only and not sent back.
  const status = text(formData, "integrationStatus");
  if (status) payload.integrationStatus = status;
  return payload;
}

function retailerId(formData: FormData): string | null {
  const id = text(formData, "retailerId");
  return isObjectId(id) ? id : null;
}

export async function createRetailerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  let created: AdminRetailer;
  try {
    ({ data: created } = await authenticatedApi<AdminRetailer>("/admin/retailers", {
      method: "POST",
      json: readRetailerForm(formData),
    }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect(`/admin/retailers/${created.id}?created=1`);
}

export async function updateRetailerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = retailerId(formData);
  if (!id) return { status: "error", message: "This retailer could not be identified. Reload the page." };
  try {
    await authenticatedApi(`/admin/retailers/${id}`, { method: "PATCH", json: readRetailerForm(formData) });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Retailer saved." };
}

async function retailerCommand(formData: FormData, command: "archive" | "restore", message: string): Promise<FormState> {
  const id = retailerId(formData);
  if (!id) return { status: "error", message: "This retailer could not be identified. Reload the page." };
  try {
    await authenticatedApi(`/admin/retailers/${id}/${command}`, { method: "POST" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message };
}

export async function archiveRetailerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return retailerCommand(formData, "archive", "Retailer archived. It and its stores are hidden from the website.");
}

export async function restoreRetailerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return retailerCommand(formData, "restore", "Retailer restored. Enable it to show it on the website again.");
}

export async function deleteRetailerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = retailerId(formData);
  if (!id) return { status: "error", message: "This retailer could not be identified. Reload the page." };
  try {
    await authenticatedApi(`/admin/retailers/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect("/admin/retailers?deleted=1");
}

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function uploadRetailerLogoAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = retailerId(formData);
  if (!id) return { status: "error", message: "This retailer could not be identified. Reload the page." };
  const logo = formData.get("logo");
  if (!(logo instanceof File) || logo.size === 0) return { status: "error", fieldErrors: { logo: "Choose an image to upload" } };
  if (logo.size > MAX_LOGO_BYTES) return { status: "error", fieldErrors: { logo: "The image is larger than 2 MB" } };
  if (!LOGO_TYPES.has(logo.type)) return { status: "error", fieldErrors: { logo: "Upload a PNG, JPEG or WebP image" } };

  // Forward only the fields the API expects; the API re-validates the image itself.
  const upload = new FormData();
  upload.set("logo", logo, "logo");
  upload.set("permissionBasis", text(formData, "permissionBasis"));
  upload.set("permissionNotes", text(formData, "permissionNotes"));
  if (checked(formData, "permissionConfirmed")) upload.set("permissionConfirmed", "true");

  try {
    await authenticatedApi(`/admin/retailers/${id}/logo`, { method: "POST", formData: upload });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { logo: "logo", permissionBasis: "permissionBasis", permissionConfirmed: "permissionConfirmed" });
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Logo uploaded." };
}

export async function removeRetailerLogoAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = retailerId(formData);
  if (!id) return { status: "error", message: "This retailer could not be identified. Reload the page." };
  try {
    await authenticatedApi(`/admin/retailers/${id}/logo`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Logo removed." };
}
