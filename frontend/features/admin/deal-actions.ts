"use server";

import { refresh, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { ApiError } from "@/lib/api/http";
import { DEALS_CACHE_TAG } from "@/services/server/deal-service";
import { authenticatedApi } from "@/services/server/session";
import type { AdminDeal } from "@/types/admin";
import { DEAL_STATUS_LABELS, type DealAction } from "@/types/deals";
import { checked, formErrorFromApi, type FormState, isObjectId, text } from "./form-state";

/**
 * Deal mutations. The API re-validates every rule (prices, dates, where the offer applies,
 * provenance) and decides who may publish; these actions only shape the request and the answer.
 */

const ACTIONS: readonly DealAction[] = ["approve", "reject", "verify", "mark_unverified", "expire"];
const UNKNOWN: FormState = { status: "error", message: "This deal could not be identified. Reload the page." };

function readDealForm(formData: FormData): Record<string, unknown> {
  const scope = text(formData, "scope");
  const promotionType = text(formData, "promotionType") || "sale";
  const optional = (name: string) => text(formData, name) || null;
  const payload: Record<string, unknown> = {
    retailerId: text(formData, "retailerId"),
    scope: scope || undefined,
    // Only the place that matches the scope is sent; the API derives the cities covered.
    storeId: scope === "store" ? optional("storeId") : null,
    cityId: scope === "city" ? optional("cityId") : null,
    regionId: scope === "region" ? optional("regionId") : null,
    promotionType,
    regularPrice: optional("regularPrice"),
    salePrice: text(formData, "salePrice"),
    multiBuyQuantity: promotionType === "multi_buy" ? optional("multiBuyQuantity") : null,
    title: optional("title"),
    description: optional("description"),
    conditions: optional("conditions"),
    startDate: optional("startDate"),
    expiryDate: optional("expiryDate"),
    sourceUrl: optional("sourceUrl"),
    sourceNote: optional("sourceNote"),
    publish: checked(formData, "publish"),
    confirmLargeDiscount: checked(formData, "confirmLargeDiscount"),
  };
  const priceUnit = text(formData, "priceUnit");
  if (priceUnit) payload.priceUnit = priceUnit;
  // Sent only by forms of offers taken from a flyer (other edits keep the deal's flyer).
  if (formData.has("flyerId")) {
    payload.flyerId = optional("flyerId");
    payload.flyerPage = optional("flyerPage");
  }
  return payload;
}

/** Validation errors, plus the two answers the form handles specially. */
function dealFormError(error: unknown): FormState {
  if (error instanceof ApiError) {
    const largeDiscount = error.details.find((detail) => detail.code === "confirm_large_discount");
    if (largeDiscount) {
      return {
        status: "error",
        message: largeDiscount.message,
        fieldErrors: { salePrice: largeDiscount.message },
        confirmationRequired: "large_discount",
      };
    }
    const existing = error.context?.dealId;
    if (error.status === 409 && typeof existing === "string") {
      return { status: "error", message: error.message, existingId: existing };
    }
  }
  return formErrorFromApi(error);
}

function dealId(formData: FormData): string | null {
  const id = text(formData, "dealId");
  return isObjectId(id) ? id : null;
}

function statusMessage(deal: AdminDeal): string {
  if (deal.status === "active") return deal.publiclyVisible ? "It is live on the website." : "It is active but hidden from the website (see below).";
  if (deal.status === "pending_review") return "It is waiting for a reviewer.";
  return `Status: ${DEAL_STATUS_LABELS[deal.status].toLowerCase()}.`;
}

export async function createDealAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const productId = text(formData, "productId");
  if (!isObjectId(productId)) return { status: "error", message: "Choose the product first." };
  let created: AdminDeal;
  try {
    ({ data: created } = await authenticatedApi<AdminDeal>("/admin/deals", { method: "POST", json: { productId, ...readDealForm(formData) } }));
  } catch (error) {
    unstable_rethrow(error);
    return dealFormError(error);
  }
  updateTag(DEALS_CACHE_TAG);
  redirect(`/admin/deals/${created.id}?created=1`);
}

export async function updateDealAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = dealId(formData);
  if (!id) return UNKNOWN;
  let saved: AdminDeal;
  try {
    ({ data: saved } = await authenticatedApi<AdminDeal>(`/admin/deals/${id}`, { method: "PATCH", json: readDealForm(formData) }));
  } catch (error) {
    unstable_rethrow(error);
    return dealFormError(error);
  }
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message: `Deal saved. ${statusMessage(saved)}` };
}

/**
 * Review decisions: approve, reject (with a reason), verify, mark unverified, end now. The decision
 * changes which buttons the page shows, so the outcome is shown by the deal page (`?decision=`).
 */
export async function dealReviewAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = dealId(formData);
  const action = text(formData, "action") as DealAction;
  if (!id || !ACTIONS.includes(action)) return UNKNOWN;
  const note = text(formData, "note");
  if (action === "reject" && !note) {
    return { status: "error", message: "Say why the deal is rejected.", fieldErrors: { note: "Say why the deal is rejected" } };
  }
  try {
    await authenticatedApi<AdminDeal>(`/admin/deals/${id}/actions`, { method: "POST", json: { action, ...(note ? { note } : {}) } });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(DEALS_CACHE_TAG);
  redirect(`/admin/deals/${id}?decision=${action}`);
}

export async function deleteDealAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = dealId(formData);
  if (!id) return UNKNOWN;
  try {
    await authenticatedApi(`/admin/deals/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(DEALS_CACHE_TAG);
  redirect("/admin/deals?deleted=1");
}
