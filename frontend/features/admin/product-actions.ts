"use server";

import { refresh, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { CATALOGUE_CACHE_TAG } from "@/services/server/catalogue-service";
import { DEALS_CACHE_TAG } from "@/services/server/deal-service";
import { authenticatedApi } from "@/services/server/session";
import type { AdminProduct } from "@/types/admin";
import { parseAttributes, parseBarcodes } from "./catalogue-form";
import { forwardCatalogueImage } from "./catalogue-image-upload";
import { allTexts, checked, duplicateCandidates, formErrorFromApi, type FormState, isObjectId, text } from "./form-state";

/**
 * Product mutations. The API re-validates everything (sizes, barcodes, duplicates) and remains
 * the authority on permissions.
 */

type ReadResult = { ok: true; payload: Record<string, unknown> } | { ok: false; state: FormState };

function readProductForm(formData: FormData): ReadResult {
  const attributes = parseAttributes(text(formData, "attributes"));
  if (!attributes.ok) {
    return { ok: false, state: { status: "error", message: "Please correct the highlighted fields.", fieldErrors: { attributes: attributes.error } } };
  }
  const soldBy = text(formData, "soldBy") || "package";
  const payload: Record<string, unknown> = {
    name: text(formData, "name"),
    brand: text(formData, "brand"),
    description: text(formData, "description"),
    categoryId: text(formData, "categoryId"),
    soldBy,
    // Products sold by weight or by the piece have no package size.
    size: soldBy === "package" ? text(formData, "size") : null,
    barcodes: parseBarcodes(text(formData, "barcodes")),
    countryCodes: allTexts(formData, "countryCodes"),
    attributes: attributes.attributes,
    enabled: checked(formData, "enabled"),
  };
  const slug = text(formData, "slug");
  if (slug) payload.slug = slug;
  return { ok: true, payload };
}

function productId(formData: FormData): string | null {
  const id = text(formData, "productId");
  return isObjectId(id) ? id : null;
}

const UNKNOWN: FormState = { status: "error", message: "This product could not be identified. Reload the page." };

function done(message: string): FormState {
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message };
}

async function command(formData: FormData, path: (id: string) => string, message: string): Promise<FormState> {
  const id = productId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(path(id), { method: "POST" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  return done(message);
}

export async function createProductAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const form = readProductForm(formData);
  if (!form.ok) return form.state;
  let created: AdminProduct;
  try {
    ({ data: created } = await authenticatedApi<AdminProduct>("/admin/products", {
      method: "POST",
      json: { ...form.payload, distinctFrom: allTexts(formData, "distinctFrom").filter(isObjectId) },
    }));
  } catch (error) {
    unstable_rethrow(error);
    const duplicates = duplicateCandidates(error);
    if (duplicates) {
      return {
        status: "error",
        message: "This product looks like one already in the catalogue. Check the products below before saving.",
        duplicates,
      };
    }
    return formErrorFromApi(error);
  }
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect(`/admin/products/${created.id}?created=1`);
}

export async function updateProductAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = productId(formData);
  if (!id) return UNKNOWN;
  const form = readProductForm(formData);
  if (!form.ok) return form.state;
  let reviewsRaised = 0;
  try {
    const { meta } = await authenticatedApi<AdminProduct, { reviewsRaised?: number }>(`/admin/products/${id}`, {
      method: "PATCH",
      json: form.payload,
    });
    reviewsRaised = meta?.reviewsRaised ?? 0;
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  if (reviewsRaised === 0) return done("Product saved.");
  const others = reviewsRaised === 1 ? "another product" : `${reviewsRaised} other products`;
  return done(`Product saved. It now looks like ${others}, so a review was opened in Matching.`);
}

export async function archiveProductAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return command(formData, (id) => `/admin/products/${id}/archive`, "Product archived. It is hidden from the website.");
}

export async function restoreProductAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return command(formData, (id) => `/admin/products/${id}/restore`, "Product restored. Enable it to show it on the website again.");
}

export async function deleteProductAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = productId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/products/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect("/admin/products?deleted=1");
}

/** Merges this product (a confirmed duplicate) into the product chosen to keep. */
export async function mergeProductAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = productId(formData);
  const targetId = text(formData, "targetId");
  if (!id || !isObjectId(targetId)) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/products/${id}/merge`, { method: "POST", json: { targetId } });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect(`/admin/products/${targetId}?merged=1`);
}

export async function uploadProductImageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = productId(formData);
  if (!id) return UNKNOWN;
  const failure = await forwardCatalogueImage(`/admin/products/${id}/image`, formData);
  return failure ?? done("Image uploaded.");
}

export async function removeProductImageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = productId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/products/${id}/image`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  return done("Image removed.");
}
