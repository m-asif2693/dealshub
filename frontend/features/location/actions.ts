"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ApiError } from "@/lib/api/http";
import { resolveLocation } from "@/services/server/location-service";
import {
  buildCityPath,
  compactPostalCode,
  LOCATION_COOKIE,
  LOCATION_COOKIE_MAX_AGE_SECONDS,
  serializeLocationCookie,
} from "./location-cookie";

export type LocationField = "country" | "region" | "city" | "postalCode";

export interface SaveLocationState {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Partial<Record<LocationField, string>>;
}

const optionalText = z.preprocess((value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined), z.string().max(12).optional());

const formSchema = z.object({
  country: z.string().regex(/^[a-z]{2}$/, "Choose a country"),
  region: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Choose a province or state"),
  city: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Choose a city"),
  postalCode: optionalText,
});

/**
 * Saves the visitor's location. The API validates the whole hierarchy (and the postal code
 * against the selected city) before anything is stored; nothing from the form is trusted.
 */
export async function saveLocationAction(_previous: SaveLocationState, formData: FormData): Promise<SaveLocationState> {
  const parsed = formSchema.safeParse({
    country: formData.get("country") ?? "",
    region: formData.get("region") ?? "",
    city: formData.get("city") ?? "",
    postalCode: formData.get("postalCode") ?? undefined,
  });
  if (!parsed.success) {
    const fieldErrors: SaveLocationState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as LocationField;
      fieldErrors[field] ??= issue.message;
    }
    return { status: "error", message: "Please choose your country, province or state, and city.", fieldErrors };
  }

  let location;
  try {
    location = await resolveLocation(parsed.data);
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "INVALID_POSTAL_CODE" || error.code === "POSTAL_CODE_OUTSIDE_CITY") {
        return { status: "error", fieldErrors: { postalCode: error.message } };
      }
      if (error.code === "LOCATION_NOT_FOUND" || error.code === "VALIDATION_ERROR") {
        return { status: "error", message: "That location isn't available yet. Please choose another one." };
      }
    }
    console.error("Failed to save location", error);
    return { status: "error", message: "We couldn't save your location right now. Please try again." };
  }

  const cookieStore = await cookies();
  cookieStore.set(
    LOCATION_COOKIE,
    serializeLocationCookie({
      country: location.country.slug,
      region: location.region.slug,
      city: location.city.slug,
      postalCode: location.postalCode ? compactPostalCode(location.postalCode) : null,
    }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: LOCATION_COOKIE_MAX_AGE_SECONDS,
    },
  );

  redirect(buildCityPath({ country: location.country.slug, region: location.region.slug, city: location.city.slug }));
}
