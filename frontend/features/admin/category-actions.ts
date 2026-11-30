"use server";

import { refresh, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { CATALOGUE_CACHE_TAG } from "@/services/server/catalogue-service";
import { DEALS_CACHE_TAG } from "@/services/server/deal-service";
import { authenticatedApi } from "@/services/server/session";
import type { AdminCategory } from "@/types/admin";
import { forwardCatalogueImage } from "./catalogue-image-upload";
import { checked, formErrorFromApi, type FormState, isObjectId, text } from "./form-state";

/**
 * Category mutations. Each action is authorised again by the API and expires the public catalogue
 * cache so changes show up immediately.
 */

function readCategoryForm(formData: FormData): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: text(formData, "name"),
    description: text(formData, "description"),
    parentId: text(formData, "parentId") || null,
    countryCode: text(formData, "countryCode") || null,
    icon: text(formData, "icon") || "shopping-basket",
    enabled: checked(formData, "enabled"),
  };
  const slug = text(formData, "slug");
  if (slug) payload.slug = slug;
  return payload;
}

function categoryId(formData: FormData): string | null {
  const id = text(formData, "categoryId");
  return isObjectId(id) ? id : null;
}

const UNKNOWN: FormState = { status: "error", message: "This category could not be identified. Reload the page." };

function done(message: string): FormState {
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message };
}

export async function createCategoryAction(_previous: FormState, formData: FormData): Promise<FormState> {
  let created: AdminCategory;
  try {
    ({ data: created } = await authenticatedApi<AdminCategory>("/admin/categories", { method: "POST", json: readCategoryForm(formData) }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect(`/admin/categories/${created.id}?created=1`);
}

export async function updateCategoryAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = categoryId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/categories/${id}`, { method: "PATCH", json: readCategoryForm(formData) });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  return done("Category saved.");
}

/** Moves a category up or down among its siblings (plain form action on the category list). */
export async function moveCategoryAction(formData: FormData): Promise<void> {
  const id = categoryId(formData);
  const direction = text(formData, "direction");
  if (!id || (direction !== "up" && direction !== "down")) return;
  await authenticatedApi(`/admin/categories/${id}/move`, { method: "POST", json: { direction } });
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
}

export async function deleteCategoryAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = categoryId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/categories/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect("/admin/categories?deleted=1");
}

export async function uploadCategoryImageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = categoryId(formData);
  if (!id) return UNKNOWN;
  const failure = await forwardCatalogueImage(`/admin/categories/${id}/image`, formData);
  return failure ?? done("Image uploaded.");
}

export async function removeCategoryImageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = categoryId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/categories/${id}/image`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  return done("Image removed.");
}
