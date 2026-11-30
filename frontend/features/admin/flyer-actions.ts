"use server";

import { refresh, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { FLYERS_CACHE_TAG } from "@/services/server/flyer-service";
import { authenticatedApi } from "@/services/server/session";
import type { AdminFlyer, FlyerAction } from "@/types/flyers";
import { formErrorFromApi, type FormState, isObjectId, text } from "./form-state";

/**
 * Weekly flyer mutations. The API checks every rule again (dates, area, the source's permission
 * before any page is stored) and who may change flyers; these actions only shape the requests.
 */

const ACTIONS: readonly FlyerAction[] = ["publish", "withdraw", "verify"];
const UNKNOWN: FormState = { status: "error", message: "This flyer could not be identified. Reload the page." };

/** Same limits as the API: 8 MB, PNG/JPEG/WebP (the API checks the bytes themselves again). */
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function flyerId(formData: FormData): string | null {
  const id = text(formData, "flyerId");
  return isObjectId(id) ? id : null;
}

function readFlyerForm(formData: FormData, creating: boolean): Record<string, unknown> {
  const scope = text(formData, "scope");
  const optional = (name: string) => text(formData, name) || null;
  const payload: Record<string, unknown> = {
    scope: scope || undefined,
    // Only the place that matches the scope is sent; the API derives the cities covered.
    storeId: scope === "store" ? optional("storeId") : null,
    cityId: scope === "city" ? optional("cityId") : null,
    regionId: scope === "region" ? optional("regionId") : null,
    title: text(formData, "title"),
    flyerUrl: text(formData, "flyerUrl"),
    documentUrl: optional("documentUrl"),
    startDate: text(formData, "startDate") || undefined,
    expiryDate: text(formData, "expiryDate") || undefined,
    sourceId: optional("sourceId"),
    notes: optional("notes"),
  };
  if (creating) payload.retailerId = text(formData, "retailerId");
  return payload;
}

export async function createFlyerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  let created: AdminFlyer;
  try {
    ({ data: created } = await authenticatedApi<AdminFlyer>("/admin/flyers", { method: "POST", json: readFlyerForm(formData, true) }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  redirect(`/admin/flyers/${created.id}?created=1`);
}

export async function updateFlyerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = flyerId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi<AdminFlyer>(`/admin/flyers/${id}`, { method: "PATCH", json: readFlyerForm(formData, false) });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(FLYERS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Flyer saved." };
}

/** publish / withdraw (with a reason) / verify. The outcome is shown by the flyer page (`?decision=`). */
export async function flyerDecisionAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = flyerId(formData);
  const action = text(formData, "action") as FlyerAction;
  if (!id || !ACTIONS.includes(action)) return UNKNOWN;
  const note = text(formData, "note");
  if (action === "withdraw" && !note) {
    return { status: "error", message: "Say why the flyer is withdrawn.", fieldErrors: { note: "Say why the flyer is withdrawn" } };
  }
  try {
    await authenticatedApi<AdminFlyer>(`/admin/flyers/${id}/actions`, { method: "POST", json: { action, ...(note ? { note } : {}) } });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(FLYERS_CACHE_TAG);
  redirect(`/admin/flyers/${id}?decision=${action}`);
}

export async function deleteFlyerAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = flyerId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/flyers/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  redirect("/admin/flyers?deleted=1");
}

/** Adds one page image (only accepted by the API when the flyer's source permits redistribution). */
export async function uploadFlyerPageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = flyerId(formData);
  if (!id) return UNKNOWN;
  const image = formData.get("image");
  if (!(image instanceof File) || image.size === 0) return { status: "error", fieldErrors: { image: "Choose a page image to upload" } };
  if (image.size > MAX_PAGE_BYTES) return { status: "error", fieldErrors: { image: "The image is larger than 8 MB" } };
  if (!IMAGE_TYPES.has(image.type)) return { status: "error", fieldErrors: { image: "Upload a PNG, JPEG or WebP image" } };
  const upload = new FormData();
  upload.set("image", image, "page");
  try {
    await authenticatedApi(`/admin/flyers/${id}/pages`, { method: "POST", formData: upload });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { image: "image" });
  }
  updateTag(FLYERS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Page added." };
}

export async function removeFlyerPageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = flyerId(formData);
  const pageId = text(formData, "pageId");
  if (!id || !isObjectId(pageId)) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/flyers/${id}/pages/${pageId}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(FLYERS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Page removed." };
}

/** Moves one page up or down; the API receives the whole new order. */
export async function moveFlyerPageAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = flyerId(formData);
  const pageId = text(formData, "pageId");
  const direction = text(formData, "direction");
  if (!id || !isObjectId(pageId) || (direction !== "up" && direction !== "down")) return UNKNOWN;
  try {
    const { data: flyer } = await authenticatedApi<AdminFlyer>(`/admin/flyers/${id}`);
    const order = flyer.pages.map((page) => page.id);
    const index = order.indexOf(pageId);
    const target = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= order.length) return { status: "idle" };
    [order[index], order[target]] = [order[target]!, order[index]!];
    await authenticatedApi(`/admin/flyers/${id}/pages/order`, { method: "PUT", json: { pageIds: order } });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(FLYERS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Page moved." };
}
