import sharp from 'sharp';
import { AppError, ErrorCodes } from '../../utils/app-error';

export type DetectedImageType = 'png' | 'jpeg' | 'webp';

export const LOGO_MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const LOGO_MAX_DIMENSION = 512;
/** Rejects "decompression bombs" before decoding them. */
const MAX_INPUT_PIXELS = 25_000_000;

/**
 * Identifies an image by its signature bytes, never by file name or the client's Content-Type.
 * Only PNG, JPEG and WebP are accepted; SVG (which can carry scripts) never reaches the decoder.
 */
export function detectImageType(buffer: Buffer): DetectedImageType | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp';
  }
  return null;
}

export interface ProcessedImage {
  data: Buffer;
  contentType: 'image/webp';
  width: number;
  height: number;
  bytes: number;
}

function unsupported(): AppError {
  return new AppError(415, ErrorCodes.UNSUPPORTED_MEDIA_TYPE, 'Upload a PNG, JPEG or WebP image');
}

interface RenditionOptions {
  maxDimension: number;
  quality: number;
}

async function render(input: Buffer, { maxDimension, quality }: RenditionOptions): Promise<ProcessedImage> {
  const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, animated: false, failOn: 'error' })
    .rotate()
    .resize({ width: maxDimension, height: maxDimension, fit: 'inside', withoutEnlargement: true })
    .webp({ quality, alphaQuality: 100 })
    .toBuffer({ resolveWithObject: true });
  return { data, contentType: 'image/webp', width: info.width, height: info.height, bytes: data.length };
}

function unreadable(field: string): AppError {
  return new AppError(400, ErrorCodes.VALIDATION_ERROR, 'The image could not be read. Upload a valid PNG, JPEG or WebP file.', {
    details: [{ path: field, message: 'The image could not be read' }],
  });
}

/**
 * Re-encodes an uploaded logo: decodes it, applies EXIF orientation, fits it within 512x512 and
 * writes a fresh WebP. Re-encoding drops metadata (EXIF/GPS) and anything that is not pixels.
 */
export async function processLogoImage(input: Buffer): Promise<ProcessedImage> {
  if (!detectImageType(input)) throw unsupported();
  try {
    return await render(input, { maxDimension: LOGO_MAX_DIMENSION, quality: 90 });
  } catch {
    throw unreadable('logo');
  }
}

/** Product and category photos may be larger than logos (manufacturer pack shots). */
export const CATALOGUE_IMAGE_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const CATALOGUE_IMAGE_MAX_DIMENSION = 1000;
const CATALOGUE_THUMBNAIL_MAX_DIMENSION = 320;

export interface ProcessedCatalogueImage {
  main: ProcessedImage;
  thumbnail: ProcessedImage;
}

/**
 * Re-encodes a product or category photo into two WebP renditions: the page image (max 1000 px)
 * and a list thumbnail (max 320 px). Same safety rules as logos: signature check, pixel limit,
 * metadata stripped.
 */
export async function processCatalogueImage(input: Buffer, field = 'image'): Promise<ProcessedCatalogueImage> {
  if (!detectImageType(input)) throw unsupported();
  try {
    const main = await render(input, { maxDimension: CATALOGUE_IMAGE_MAX_DIMENSION, quality: 85 });
    const thumbnail = await render(main.data, { maxDimension: CATALOGUE_THUMBNAIL_MAX_DIMENSION, quality: 80 });
    return { main, thumbnail };
  } catch {
    throw unreadable(field);
  }
}

/** Flyer pages must stay readable: a larger page rendition, and a thumbnail for the page strip. */
export const FLYER_PAGE_MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const FLYER_PAGE_MAX_DIMENSION = 1800;
const FLYER_PAGE_THUMBNAIL_MAX_DIMENSION = 360;

/** Re-encodes a flyer page (same safety rules as other uploads: signature, pixel limit, metadata stripped). */
export async function processFlyerPage(input: Buffer, field = 'image'): Promise<ProcessedCatalogueImage> {
  if (!detectImageType(input)) throw unsupported();
  try {
    const main = await render(input, { maxDimension: FLYER_PAGE_MAX_DIMENSION, quality: 82 });
    const thumbnail = await render(main.data, { maxDimension: FLYER_PAGE_THUMBNAIL_MAX_DIMENSION, quality: 78 });
    return { main, thumbnail };
  } catch {
    throw unreadable(field);
  }
}
