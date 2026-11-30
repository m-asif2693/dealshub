import "server-only";
import { unstable_rethrow } from "next/navigation";
import { authenticatedApi } from "@/services/server/session";
import { checked, formErrorFromApi, type FormState, text } from "./form-state";

/** Same limits as the API: 5 MB, PNG/JPEG/WebP (the API checks the bytes themselves again). */
export const MAX_CATALOGUE_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * Forwards a product or category image upload to the API with its permission record. Returns a
 * form state for errors, or null when the upload succeeded.
 */
export async function forwardCatalogueImage(apiPath: string, formData: FormData): Promise<FormState | null> {
  const image = formData.get("image");
  if (!(image instanceof File) || image.size === 0) return { status: "error", fieldErrors: { image: "Choose an image to upload" } };
  if (image.size > MAX_CATALOGUE_IMAGE_BYTES) return { status: "error", fieldErrors: { image: "The image is larger than 5 MB" } };
  if (!IMAGE_TYPES.has(image.type)) return { status: "error", fieldErrors: { image: "Upload a PNG, JPEG or WebP image" } };

  // Forward only the fields the API expects.
  const upload = new FormData();
  upload.set("image", image, "image");
  upload.set("permissionBasis", text(formData, "permissionBasis"));
  upload.set("permissionNotes", text(formData, "permissionNotes"));
  upload.set("sourceUrl", text(formData, "sourceUrl"));
  if (checked(formData, "permissionConfirmed")) upload.set("permissionConfirmed", "true");

  try {
    await authenticatedApi(apiPath, { method: "POST", formData: upload });
    return null;
  } catch (error) {
    unstable_rethrow(error);
    return formErrorFromApi(error, {
      image: "image",
      permissionBasis: "permissionBasis",
      permissionConfirmed: "permissionConfirmed",
      sourceUrl: "sourceUrl",
    });
  }
}
