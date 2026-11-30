import { Schema, Types } from 'mongoose';
import { logger } from '../../config/logger';
import { processCatalogueImage } from './image';
import { getStorage, type MediaFolder, newMediaKey, thumbnailKey } from './storage';

/**
 * Product and category photos. Pack shots and stock photos are copyrighted, so an image is stored
 * only together with the reason DealsHub may display it (recorded by the admin who uploads it).
 * Without an image the website shows a neutral icon.
 */
export const IMAGE_PERMISSION_BASES = [
  'own_photo',
  'manufacturer_provided',
  'retailer_provided',
  'licensed',
  'open_licence',
  'other',
] as const;
export type ImagePermissionBasis = (typeof IMAGE_PERMISSION_BASES)[number];

export interface CatalogueImage {
  /** Page rendition; the thumbnail lives at thumbnailKey(key). */
  key: string;
  width: number;
  height: number;
  bytes: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
  permissionBasis: ImagePermissionBasis;
  permissionNotes: string | null;
  /** Where the image came from (e.g. the manufacturer's media kit), when known. */
  sourceUrl: string | null;
  uploadedBy: Types.ObjectId | null;
  uploadedAt: Date;
}

export const catalogueImageSchema = new Schema<CatalogueImage>(
  {
    key: { type: String, required: true },
    width: { type: Number, required: true, min: 1 },
    height: { type: Number, required: true, min: 1 },
    bytes: { type: Number, required: true, min: 1 },
    thumbnailWidth: { type: Number, required: true, min: 1 },
    thumbnailHeight: { type: Number, required: true, min: 1 },
    permissionBasis: { type: String, required: true, enum: IMAGE_PERMISSION_BASES },
    permissionNotes: { type: String, default: null, maxlength: 1000 },
    sourceUrl: { type: String, default: null, maxlength: 2048 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false },
);

export interface CatalogueImageDto {
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
  bytes: number;
  permissionBasis: ImagePermissionBasis;
  permissionNotes: string | null;
  sourceUrl: string | null;
  uploadedAt: string;
}

/** Public image references (no permission details). */
export interface PublicImageDto {
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
}

export function toPublicImageDto(image: CatalogueImage | null): PublicImageDto | null {
  if (!image) return null;
  const storage = getStorage();
  return {
    url: storage.publicUrl(image.key),
    thumbnailUrl: storage.publicUrl(thumbnailKey(image.key)),
    width: image.width,
    height: image.height,
    thumbnailWidth: image.thumbnailWidth,
    thumbnailHeight: image.thumbnailHeight,
  };
}

export function toCatalogueImageDto(image: CatalogueImage | null): CatalogueImageDto | null {
  const references = toPublicImageDto(image);
  if (!image || !references) return null;
  return {
    ...references,
    bytes: image.bytes,
    permissionBasis: image.permissionBasis,
    permissionNotes: image.permissionNotes,
    sourceUrl: image.sourceUrl,
    uploadedAt: image.uploadedAt.toISOString(),
  };
}

export interface CatalogueImageUpload {
  file: Buffer;
  permissionBasis: ImagePermissionBasis;
  permissionNotes?: string | null | undefined;
  sourceUrl?: string | null | undefined;
}

/** Re-encodes an upload, stores both renditions and returns the record to embed. */
export async function storeCatalogueImage(
  folder: Extract<MediaFolder, 'product-images' | 'category-images'>,
  upload: CatalogueImageUpload,
  uploadedBy: string | null,
  now: Date,
): Promise<CatalogueImage> {
  const processed = await processCatalogueImage(upload.file);
  const key = newMediaKey(folder, 'webp');
  const storage = getStorage();
  await storage.put(key, processed.main.data, processed.main.contentType);
  try {
    await storage.put(thumbnailKey(key), processed.thumbnail.data, processed.thumbnail.contentType);
  } catch (error) {
    await deleteCatalogueImage({ key }, 'thumbnail upload failed');
    throw error;
  }
  return {
    key,
    width: processed.main.width,
    height: processed.main.height,
    bytes: processed.main.bytes,
    thumbnailWidth: processed.thumbnail.width,
    thumbnailHeight: processed.thumbnail.height,
    permissionBasis: upload.permissionBasis,
    permissionNotes: upload.permissionNotes ?? null,
    sourceUrl: upload.sourceUrl ?? null,
    uploadedBy: uploadedBy ? new Types.ObjectId(uploadedBy) : null,
    uploadedAt: now,
  };
}

/** Deletes both renditions. Never throws: an orphaned file is harmless, a failed request is not. */
export async function deleteCatalogueImage(image: Pick<CatalogueImage, 'key'> | null, context: string): Promise<void> {
  if (!image) return;
  const storage = getStorage();
  for (const key of [image.key, thumbnailKey(image.key)]) {
    try {
      await storage.delete(key);
    } catch (err) {
      logger.warn({ err, key, context }, 'Failed to delete a catalogue image file');
    }
  }
}

/** What the audit log records about an image. */
export function imageAuditSnapshot(image: CatalogueImage | null): Record<string, unknown> | null {
  return image ? { key: image.key, permissionBasis: image.permissionBasis, sourceUrl: image.sourceUrl } : null;
}
