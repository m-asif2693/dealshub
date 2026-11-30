import { type Request, type Response, Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requirePermission } from '../../middleware/authenticate';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { buildPaginationMeta, paginationQuerySchema, toSkipLimit } from '../../utils/pagination';
import { objectIdSchema } from '../../validators/common';
import { optionalTextSchema } from '../../validators/fields';
import { parseRequest } from '../../validators/request';
import { actorFromRequest } from '../audit/actor';
import { hasPermission } from '../auth/permissions';
import { ingestionService } from '../collection/ingestion.service';
import { productDisplayName } from '../products/product.dto';
import { productRepository } from '../products/product.repository';
import { retailerRepository } from '../retailers/retailer.repository';
import { sourceRepository } from '../sources/source.repository';
import type { ListingReviewRecord, ListingReviewStatus } from './listing-review.models';
import { LISTING_REVIEW_STATUSES } from './listing-review.models';
import { listingReviewRepository } from './listing-review.repository';

export interface ListingReviewDto {
  id: string;
  status: ListingReviewStatus;
  decision: 'needs_review' | 'no_match';
  source: { id: string; name: string } | null;
  retailer: { id: string; name: string; countryCode: string } | null;
  listing: { name: string; brand: string | null; size: string | null; barcode: string | null; url: string | null };
  externalProductId: string | null;
  candidates: {
    product: { id: string; displayName: string; slug: string; size: string | null; archived: boolean } | null;
    verdict: string;
    score: number;
    reasons: string[];
    differences: string[];
  }[];
  heldOffers: { externalId: string; salePrice: string | null; regularPrice: string | null; currencyCode: string | null; expiryDate: string | null; receivedAt: string }[];
  resolvedProduct: { id: string; displayName: string } | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

async function toDtos(records: ListingReviewRecord[]): Promise<ListingReviewDto[]> {
  const productIds = records.flatMap((record) => [...record.candidates.map((c) => c.productId), ...(record.resolvedProductId ? [record.resolvedProductId] : [])]);
  const [products, sources, retailers] = await Promise.all([
    productRepository.findByIds([...new Map(productIds.map((id) => [id.toString(), id])).values()]),
    sourceRepository.findByIds([...new Map(records.map((r) => [r.sourceId.toString(), r.sourceId])).values()]),
    retailerRepository.findByIds([...new Map(records.map((r) => [r.retailerId.toString(), r.retailerId])).values()]),
  ]);
  const productsById = new Map(products.map((p) => [p._id.toString(), p]));
  const sourcesById = new Map(sources.map((s) => [s._id.toString(), s]));
  const retailersById = new Map(retailers.map((r) => [r._id.toString(), r]));
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return records.map((record) => {
    const source = sourcesById.get(record.sourceId.toString());
    const retailer = retailersById.get(record.retailerId.toString());
    const resolved = record.resolvedProductId ? productsById.get(record.resolvedProductId.toString()) : undefined;
    return {
      id: record._id.toString(),
      status: record.status,
      decision: record.decision,
      source: source ? { id: source._id.toString(), name: source.name } : null,
      retailer: retailer ? { id: retailer._id.toString(), name: retailer.name, countryCode: retailer.countryCode } : null,
      listing: { ...record.listing },
      externalProductId: record.externalProductId,
      candidates: record.candidates.map((candidate) => {
        const product = productsById.get(candidate.productId.toString());
        return {
          product: product
            ? { id: product._id.toString(), displayName: productDisplayName(product), slug: product.slug, size: product.size?.display ?? null, archived: !!product.archivedAt || !!product.mergedIntoId }
            : null,
          verdict: candidate.verdict,
          score: candidate.score,
          reasons: candidate.reasons,
          differences: candidate.differences,
        };
      }),
      heldOffers: record.heldOffers.map((offer) => ({
        externalId: offer.externalId,
        salePrice: text(offer.record.salePrice),
        regularPrice: text(offer.record.regularPrice),
        currencyCode: text(offer.record.currencyCode),
        expiryDate: text(offer.record.expiryDate),
        receivedAt: offer.receivedAt.toISOString(),
      })),
      resolvedProduct: resolved ? { id: resolved._id.toString(), displayName: productDisplayName(resolved) } : null,
      resolvedAt: record.resolvedAt?.toISOString() ?? null,
      resolutionNote: record.resolutionNote,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  });
}

const listRequestSchema = z.object({
  query: paginationQuerySchema.extend({
    status: z.enum([...LISTING_REVIEW_STATUSES, 'resolved', 'all']).default('pending'),
    sourceId: objectIdSchema.optional(),
  }),
});
const idParamsSchema = z.object({ params: z.object({ reviewId: objectIdSchema }) });
const resolveRequestSchema = z.object({
  params: z.object({ reviewId: objectIdSchema }),
  body: z
    .object({
      decision: z.enum(['link', 'create', 'ignore'], { error: 'Choose link, create or ignore' }),
      productId: objectIdSchema.optional(),
      product: z
        .object({
          name: z.string().trim().min(2).max(200),
          brand: optionalTextSchema(80),
          size: optionalTextSchema(60),
          categoryId: objectIdSchema,
        })
        .strict()
        .optional(),
      note: optionalTextSchema(500).optional(),
    })
    .strict(),
});

/** Mounted under /admin/listing-reviews: collected listings waiting to be matched (spec 5.3). */
export const adminListingReviewRoutes = Router();

adminListingReviewRoutes.get('/', requirePermission('products:read'), async (req: Request, res: Response) => {
  const { query } = parseRequest(listRequestSchema, req);
  const sourceId = query.sourceId ? new Types.ObjectId(query.sourceId) : undefined;
  const { skip, limit } = toSkipLimit(query);
  const [records, total, pending] = await Promise.all([
    listingReviewRepository.list(query.status, skip, limit, sourceId),
    listingReviewRepository.count(query.status, sourceId),
    listingReviewRepository.count('pending'),
  ]);
  sendSuccess(res, await toDtos(records), { meta: { ...buildPaginationMeta(query.page, query.pageSize, total), pending } });
});

adminListingReviewRoutes.get('/:reviewId', requirePermission('products:read'), async (req: Request, res: Response) => {
  const { params } = parseRequest(idParamsSchema, req);
  const record = await listingReviewRepository.findById(params.reviewId);
  if (!record) throw AppError.notFound('Listing review not found');
  const [dto] = await toDtos([record]);
  sendSuccess(res, dto);
});

adminListingReviewRoutes.post('/:reviewId/resolve', requirePermission('matches:review'), async (req: Request, res: Response) => {
  const { params, body } = parseRequest(resolveRequestSchema, req);
  if (!req.auth) throw AppError.unauthorized();
  const result = await ingestionService.resolveListing(params.reviewId, body, actorFromRequest(req), hasPermission(req.auth.role, 'products:write'));
  const record = await listingReviewRepository.findById(params.reviewId);
  const [dto] = await toDtos(record ? [record] : []);
  sendSuccess(res, { review: dto ?? null, released: result.released });
});

export async function pendingListingCount(): Promise<number> {
  return listingReviewRepository.count('pending');
}
