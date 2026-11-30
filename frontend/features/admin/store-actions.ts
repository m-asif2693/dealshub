"use server";

import { refresh, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { authenticatedApi } from "@/services/server/session";
import { STORES_CACHE_TAG } from "@/services/server/store-service";
import { DEALS_CACHE_TAG } from "@/services/server/deal-service";
import type { AdminStore } from "@/types/admin";
import { DAYS_OF_WEEK, type OpeningPeriod } from "@/types/store";
import { checked, formErrorFromApi, type FormState, isObjectId, text } from "./form-state";

/** API error paths -> store form field names. ("use server" files may only export actions.) */
const STORE_FIELD_MAP: Record<string, string> = {
  "address.line1": "addressLine1",
  "address.line2": "addressLine2",
  "address.postalCode": "postalCode",
  "coordinates.latitude": "latitude",
  "coordinates.longitude": "longitude",
  coordinates: "coordinates",
  hours: "hours",
};

function readNumber(formData: FormData, name: string): number | null | "invalid" {
  const raw = text(formData, name);
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : "invalid";
}

/**
 * Converts the store form into the API payload. One opening period per day is edited in the
 * form ("closed" days have none).
 */
function readStoreForm(formData: FormData): { payload: Record<string, unknown>; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const latitude = readNumber(formData, "latitude");
  const longitude = readNumber(formData, "longitude");
  if (latitude === "invalid") fieldErrors.latitude = "Enter a number, e.g. 43.6426";
  if (longitude === "invalid") fieldErrors.longitude = "Enter a number, e.g. -79.3871";
  if ((latitude === null) !== (longitude === null)) fieldErrors.coordinates = "Enter both latitude and longitude, or neither";

  const periods: OpeningPeriod[] = [];
  for (const day of DAYS_OF_WEEK) {
    if (checked(formData, `hours.${day}.closed`)) continue;
    const opens = text(formData, `hours.${day}.opens`);
    const closes = text(formData, `hours.${day}.closes`);
    if (!opens && !closes) continue;
    if (!opens || !closes) {
      fieldErrors.hours = "Enter both the opening and closing time for each open day";
      continue;
    }
    // Time inputs cannot express 24:00: 00:00 – 00:00 means open all day.
    periods.push({ day, opens, closes: opens === "00:00" && closes === "00:00" ? "24:00" : closes });
  }

  const payload: Record<string, unknown> = {
    retailerId: text(formData, "retailerId"),
    cityId: text(formData, "cityId"),
    name: text(formData, "name"),
    address: {
      line1: text(formData, "addressLine1"),
      line2: text(formData, "addressLine2"),
      postalCode: text(formData, "postalCode"),
    },
    coordinates:
      typeof latitude === "number" && typeof longitude === "number" ? { latitude, longitude } : null,
    timezone: text(formData, "timezone") || null,
    hours: periods.length > 0 || checked(formData, "hoursVerified") ? { periods, verified: checked(formData, "hoursVerified") } : null,
    phone: text(formData, "phone"),
    websiteUrl: text(formData, "websiteUrl"),
    externalStoreId: text(formData, "externalStoreId"),
    enabled: checked(formData, "enabled"),
  };
  const slug = text(formData, "slug");
  if (slug) payload.slug = slug;
  return { payload, fieldErrors };
}

export async function createStoreAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const { payload, fieldErrors } = readStoreForm(formData);
  if (Object.keys(fieldErrors).length > 0) return { status: "error", message: "Please correct the highlighted fields.", fieldErrors };
  let created: AdminStore;
  try {
    ({ data: created } = await authenticatedApi<AdminStore>("/admin/stores", { method: "POST", json: payload }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, STORE_FIELD_MAP);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  redirect(`/admin/stores/${created.id}?created=1`);
}

export async function updateStoreAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, "storeId");
  if (!isObjectId(id)) return { status: "error", message: "This store could not be identified. Reload the page." };
  const { payload, fieldErrors } = readStoreForm(formData);
  if (Object.keys(fieldErrors).length > 0) return { status: "error", message: "Please correct the highlighted fields.", fieldErrors };
  try {
    await authenticatedApi(`/admin/stores/${id}`, { method: "PATCH", json: payload });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, STORE_FIELD_MAP);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message: "Store saved." };
}

async function storeCommand(formData: FormData, command: "archive" | "restore", message: string): Promise<FormState> {
  const id = text(formData, "storeId");
  if (!isObjectId(id)) return { status: "error", message: "This store could not be identified. Reload the page." };
  try {
    await authenticatedApi(`/admin/stores/${id}/${command}`, { method: "POST" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  updateTag(STORES_CACHE_TAG);
  updateTag(DEALS_CACHE_TAG);
  refresh();
  return { status: "success", message };
}

export async function archiveStoreAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return storeCommand(formData, "archive", "Store archived. It is hidden from the website.");
}

export async function restoreStoreAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return storeCommand(formData, "restore", "Store restored. Enable it to show it on the website again.");
}
