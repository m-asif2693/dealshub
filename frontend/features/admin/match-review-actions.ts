"use server";

import { refresh, updateTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { ApiError } from "@/lib/api/http";
import { CATALOGUE_CACHE_TAG } from "@/services/server/catalogue-service";
import { DEALS_CACHE_TAG } from "@/services/server/deal-service";
import { authenticatedApi } from "@/services/server/session";
import { formErrorFromApi, type FormState, isObjectId, text } from "./form-state";

/** Records a reviewer's decision on a possible duplicate. */
export async function resolveMatchReviewAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const reviewId = text(formData, "reviewId");
  const decision = text(formData, "decision");
  const keepProductId = text(formData, "keepProductId");
  if (!isObjectId(reviewId) || (decision !== "merge" && decision !== "distinct")) {
    return { status: "error", message: "This review could not be identified. Reload the page." };
  }
  if (decision === "merge" && !isObjectId(keepProductId)) return { status: "error", message: "Choose which product to keep." };
  try {
    await authenticatedApi(`/admin/match-reviews/${reviewId}/resolve`, {
      method: "POST",
      json: { decision, ...(decision === "merge" ? { keepProductId } : {}), note: text(formData, "note") },
    });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(CATALOGUE_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return {
    status: "success",
    message: decision === "merge" ? "Merged. The duplicate now redirects to the product you kept." : "Recorded as different products.",
  };
}

/** Starts a catalogue-wide duplicate check in the background worker. */
export async function requestDuplicateScanAction(): Promise<FormState> {
  let alreadyQueued = false;
  try {
    const { data } = await authenticatedApi<{ alreadyQueued: boolean }>("/admin/match-reviews/scan", { method: "POST" });
    alreadyQueued = data.alreadyQueued;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApiError && error.status === 503) {
      return { status: "error", message: "Background jobs are not available right now. Try again in a few minutes." };
    }
    return formErrorFromApi(error);
  }
  refresh();
  return {
    status: "success",
    message: alreadyQueued
      ? "A duplicate check is already queued or running."
      : "Duplicate check started. New possible duplicates appear here when it finishes, usually within a minute.",
  };
}
