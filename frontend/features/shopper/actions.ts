"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { checked, formErrorFromApi, type FormState, isObjectId, text } from "@/features/admin/form-state";
import { parseCityChoice, writeLocationCookie } from "@/features/location/write-location-cookie";
import { clearSessionCookies } from "@/lib/auth/session-cookies";
import { authenticatedApi } from "@/services/server/session";
import type { CurrentUser } from "@/types/auth";
import type { ShoppingList } from "@/types/shopper";

/**
 * The signed-in shopper's own data. The API checks ownership and every rule again; these
 * actions shape the requests and refresh the page.
 */

const UNKNOWN: FormState = { status: "error", message: "This item could not be identified. Reload the page." };

function citySlugs(formData: FormData): { country: string; region: string; city: string } | null {
  const country = text(formData, "country");
  const region = text(formData, "region");
  const city = text(formData, "city");
  return /^[a-z]{2}$/.test(country) && region && city ? { country, region, city } : null;
}

async function run(call: () => Promise<unknown>, success: string, fieldMap: Record<string, string> = {}): Promise<FormState> {
  try {
    await call();
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, fieldMap);
  }
  refresh();
  return { status: "success", message: success };
}

// ---------------------------------------------------------------- favourites

export async function toggleFavoriteAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const type = text(formData, "type");
  const id = text(formData, "id");
  if ((type !== "product" && type !== "store") || !isObjectId(id)) return UNKNOWN;
  const saved = text(formData, "saved") === "1";
  return run(
    () =>
      saved
        ? authenticatedApi(`/me/favorites/${type}s/${id}`, { method: "DELETE" })
        : authenticatedApi("/me/favorites", { method: "POST", json: { type, id } }),
    saved ? "Removed from your favourites." : "Saved to your favourites.",
  );
}

// ---------------------------------------------------------------- price tracking

export async function trackPriceAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const productId = text(formData, "productId");
  const location = citySlugs(formData);
  if (!isObjectId(productId) || !location) return UNKNOWN;
  const targetPrice = text(formData, "targetPrice");
  return run(
    () => authenticatedApi("/me/price-trackings", { method: "POST", json: { productId, location, targetPrice: targetPrice || null } }),
    targetPrice ? "Tracking this price. You'll get an alert when a verified offer reaches your target." : "Tracking this price. You'll get an alert when a verified price drops.",
  );
}

export async function updateTrackingAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, "trackingId");
  if (!isObjectId(id)) return UNKNOWN;
  const json: Record<string, unknown> = {};
  if (formData.has("targetPrice")) json.targetPrice = text(formData, "targetPrice") || null;
  if (formData.has("enabled")) json.enabled = text(formData, "enabled") === "1";
  return run(() => authenticatedApi(`/me/price-trackings/${id}`, { method: "PATCH", json }), "Price tracking updated.");
}

export async function deleteTrackingAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, "trackingId");
  if (!isObjectId(id)) return UNKNOWN;
  return run(() => authenticatedApi(`/me/price-trackings/${id}`, { method: "DELETE" }), "Stopped tracking this price.");
}

export async function markAlertsReadAction(): Promise<FormState> {
  return run(() => authenticatedApi("/me/price-alerts/read", { method: "POST" }), "All alerts marked as read.");
}

// ---------------------------------------------------------------- shopping lists

export async function createListAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const city = parseCityChoice(formData.get("cityChoice"));
  if (!city) return { status: "error", fieldErrors: { cityChoice: "Choose the city where you shop" } };
  let created: ShoppingList;
  try {
    ({ data: created } = await authenticatedApi<ShoppingList>("/me/shopping-lists", { method: "POST", json: { name: text(formData, "name"), location: city } }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { location: "cityChoice" });
  }
  redirect(`/shopping-lists/${created.id}`);
}

export async function updateListAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, "listId");
  if (!isObjectId(id)) return UNKNOWN;
  const json: Record<string, unknown> = {};
  if (formData.has("name")) json.name = text(formData, "name");
  const city = parseCityChoice(formData.get("cityChoice"));
  if (city) json.location = city;
  return run(() => authenticatedApi(`/me/shopping-lists/${id}`, { method: "PATCH", json }), "List saved.", { location: "cityChoice" });
}

export async function deleteListAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const id = text(formData, "listId");
  if (!isObjectId(id)) return UNKNOWN;
  try {
    await authenticatedApi(`/me/shopping-lists/${id}`, { method: "DELETE" });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  redirect("/shopping-lists?deleted=1");
}

/** Adds a catalogue product to an existing list, or to a new one named in the form. */
export async function addProductToListAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const productId = text(formData, "productId");
  if (!isObjectId(productId)) return UNKNOWN;
  let listId = text(formData, "listId");
  const quantity = text(formData, "quantity") || "1";
  const unit = text(formData, "unit") || undefined;
  try {
    if (listId === "new") {
      const location = citySlugs(formData);
      if (!location) return UNKNOWN;
      const { data } = await authenticatedApi<ShoppingList>("/me/shopping-lists", { method: "POST", json: { name: text(formData, "newListName") || "Groceries", location } });
      listId = data.id;
    }
    if (!isObjectId(listId)) return { status: "error", fieldErrors: { listId: "Choose a list" } };
    await authenticatedApi(`/me/shopping-lists/${listId}/items`, { method: "POST", json: { productId, quantity, unit } });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { name: "newListName" });
  }
  refresh();
  return { status: "success", message: "Added to your list.", existingId: listId };
}

export async function addCustomItemAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const listId = text(formData, "listId");
  if (!isObjectId(listId)) return UNKNOWN;
  return run(
    () =>
      authenticatedApi(`/me/shopping-lists/${listId}/items`, {
        method: "POST",
        json: {
          customName: text(formData, "customName"),
          quantity: text(formData, "quantity") || "1",
          unit: text(formData, "unit") || null,
          notes: text(formData, "notes") || null,
          preferredBrand: text(formData, "preferredBrand") || null,
        },
      }),
    "Item added.",
  );
}

export async function updateItemAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const listId = text(formData, "listId");
  const itemId = text(formData, "itemId");
  if (!isObjectId(listId) || !isObjectId(itemId)) return UNKNOWN;
  const json: Record<string, unknown> = {};
  if (formData.has("purchasedShown")) json.purchased = checked(formData, "purchased");
  if (formData.has("quantity")) json.quantity = text(formData, "quantity");
  if (formData.has("unit")) json.unit = text(formData, "unit") || null;
  if (formData.has("notes")) json.notes = text(formData, "notes") || null;
  if (formData.has("preferredBrand")) json.preferredBrand = text(formData, "preferredBrand") || null;
  return run(() => authenticatedApi(`/me/shopping-lists/${listId}/items/${itemId}`, { method: "PATCH", json }), "Saved.");
}

export async function removeItemAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const listId = text(formData, "listId");
  const itemId = text(formData, "itemId");
  if (!isObjectId(listId) || !isObjectId(itemId)) return UNKNOWN;
  return run(() => authenticatedApi(`/me/shopping-lists/${listId}/items/${itemId}`, { method: "DELETE" }), "Item removed.");
}

// ---------------------------------------------------------------- account

export async function updateProfileAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const choice = text(formData, "cityChoice");
  const city = parseCityChoice(choice);
  if (choice && !city) return { status: "error", fieldErrors: { cityChoice: "Choose a city" } };
  const postalCode = text(formData, "postalCode");
  let user: CurrentUser;
  try {
    ({ data: user } = await authenticatedApi<CurrentUser>("/users/me", {
      method: "PATCH",
      json: { name: text(formData, "name"), location: city ? { ...city, ...(postalCode ? { postalCode } : {}) } : null },
    }));
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, { "location.postalCode": "postalCode", location: "cityChoice" });
  }
  if (user.location) {
    writeLocationCookie(await cookies(), {
      country: user.location.country.slug,
      region: user.location.region.slug,
      city: user.location.city.slug,
      postalCode: user.location.postalCode,
    });
  }
  refresh();
  return { status: "success", message: "Profile saved." };
}

export async function changeEmailAction(_previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    () => authenticatedApi("/users/me/email", { method: "PUT", json: { email: text(formData, "email"), currentPassword: (formData.get("currentPassword") as string | null) ?? "" } }),
    "Email address changed. Use it to sign in from now on.",
  );
}

export async function deleteAccountAction(_previous: FormState, formData: FormData): Promise<FormState> {
  try {
    await authenticatedApi("/users/me", {
      method: "DELETE",
      json: { currentPassword: (formData.get("currentPassword") as string | null) || undefined, confirm: text(formData, "confirm") || undefined },
    });
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error);
  }
  clearSessionCookies(await cookies());
  redirect("/login?accountDeleted=1");
}
