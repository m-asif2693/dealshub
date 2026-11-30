import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type Comparison, compareProducts } from '../catalogue/matching/compare';
import { productSubject } from '../catalogue/matching/match.service';
import { NORMALIZATION_VERSION } from '../catalogue/normalization/identity';
import { toPublicImageDto } from '../media/catalogue-image';
import { type AdminProductDto, productDisplayName } from '../products/product.dto';
import type { ProductRecord } from '../products/product.model';
import { type ProductRepository, productRepository } from '../products/product.repository';
import { type ProductService, productService } from '../products/product.service';
import { type UserRepository, userRepository } from '../users/user.repository';
import type { MatchReviewRecord, MatchReviewSource, MatchReviewStatus } from './match-review.model';
import { type MatchReviewRepository, matchReviewRepository, type ReviewStatusFilter } from './match-review.repository';

export interface ReviewProductSummary {
  id: string;
  displayName: string;
  size: string | null;
  thumbnailUrl: string | null;
  status: 'active' | 'archived' | 'merged';
}

export interface MatchReviewListItemDto {
  id: string;
  status: MatchReviewStatus;
  verdict: 'exact' | 'probable';
  score: number;
  source: MatchReviewSource;
  /** null when the product was deleted. */
  product: ReviewProductSummary | null;
  candidate: ReviewProductSummary | null;
  keptProductId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface MatchReviewDto extends MatchReviewListItemDto {
  reasons: string[];
  differences: string[];
  /** The comparison as it stands now (products may have changed since the review was raised). */
  current: Comparison | null;
  productDetails: AdminProductDto | null;
  candidateDetails: AdminProductDto | null;
  resolvedBy: { id: string; name: string } | null;
  resolutionNote: string | null;
}

export interface ResolveInput {
  decision: 'merge' | 'distinct';
  /** For "merge": the product that stays; the other one is merged into it. */
  keepProductId?: string | undefined;
  note?: string | null | undefined;
}

export interface DuplicateScanReport {
  checked: number;
  reviewsRaised: number;
  identitiesRefreshed: number;
  startedAt: string;
  finishedAt: string;
}

function summary(product: ProductRecord | undefined): ReviewProductSummary | null {
  if (!product) return null;
  return {
    id: product._id.toString(),
    displayName: productDisplayName(product),
    size: product.size?.display ?? null,
    thumbnailUrl: toPublicImageDto(product.image)?.thumbnailUrl ?? null,
    status: product.mergedIntoId ? 'merged' : product.archivedAt ? 'archived' : 'active',
  };
}

export class MatchReviewService {
  constructor(
    private readonly reviews: MatchReviewRepository = matchReviewRepository,
    private readonly products: ProductRepository = productRepository,
    private readonly catalogue: ProductService = productService,
    private readonly users: UserRepository = userRepository,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async list(status: ReviewStatusFilter, pagination: { page: number; pageSize: number }): Promise<{ items: MatchReviewListItemDto[]; meta: PaginationMeta }> {
    const { skip, limit } = toSkipLimit(pagination);
    const [records, total] = await Promise.all([this.reviews.list(status, skip, limit), this.reviews.count(status)]);
    return { items: await this.toListItems(records), meta: buildPaginationMeta(pagination.page, pagination.pageSize, total) };
  }

  /** Reviews involving one product (any status), newest first. */
  async listForProduct(productId: string): Promise<MatchReviewListItemDto[]> {
    const records = await this.reviews.findForProduct(new Types.ObjectId(productId), 20);
    return this.toListItems(records);
  }

  async pendingCount(): Promise<number> {
    return this.reviews.count('pending');
  }

  async get(id: string): Promise<MatchReviewDto> {
    const review = await this.findOrThrow(id);
    const [item] = await this.toListItems([review]);
    const [product, candidate, resolver] = await Promise.all([
      this.products.findById(review.productId),
      this.products.findById(review.candidateId),
      review.resolvedBy ? this.users.findById(review.resolvedBy) : Promise.resolve(null),
    ]);
    const [productDetails, candidateDetails] = await Promise.all([
      product ? this.catalogue.getAdmin(product._id.toString()) : Promise.resolve(null),
      candidate ? this.catalogue.getAdmin(candidate._id.toString()) : Promise.resolve(null),
    ]);
    return {
      ...item!,
      reasons: review.reasons,
      differences: review.differences,
      current: product && candidate ? compareProducts(productSubject(product), productSubject(candidate)) : null,
      productDetails,
      candidateDetails,
      resolvedBy: resolver ? { id: resolver._id.toString(), name: resolver.name } : null,
      resolutionNote: review.resolutionNote,
    };
  }

  /**
   * Records a person's decision. "merge" merges the other product into the one kept; "distinct"
   * marks the pair as different products for good.
   */
  async resolve(id: string, input: ResolveInput, actor: ActorContext): Promise<MatchReviewDto> {
    const review = await this.findOrThrow(id);
    if (review.status !== 'pending') throw AppError.conflict(`This review was already resolved (${review.status}).`);
    const now = this.clock();
    const resolvedBy = actor.userId ? new Types.ObjectId(actor.userId) : null;
    const note = input.note?.trim() || null;
    const [product, candidate] = await Promise.all([this.products.findById(review.productId), this.products.findById(review.candidateId)]);
    const pairName = `${product ? productDisplayName(product) : 'deleted product'} / ${candidate ? productDisplayName(candidate) : 'deleted product'}`;

    if (input.decision === 'distinct') {
      const resolved = await this.reviews.resolve(review._id, { status: 'distinct', keptProductId: null, resolvedBy, resolvedAt: now, resolutionNote: note });
      if (!resolved) throw AppError.conflict('Someone resolved this review a moment ago.');
    } else {
      const ids = [review.productId.toString(), review.candidateId.toString()];
      if (!input.keepProductId || !ids.includes(input.keepProductId)) {
        throw AppError.invalidField('body.keepProductId', 'Choose which of the two products to keep');
      }
      if (!product || !candidate) throw AppError.conflict('One of these products no longer exists, so they cannot be merged.');
      const removeId = ids.find((candidateId) => candidateId !== input.keepProductId)!;
      // Claim the review first so the merge's clean-up (closing the duplicate's open reviews) skips it.
      const claimed = await this.reviews.resolve(review._id, {
        status: 'merged',
        keptProductId: new Types.ObjectId(input.keepProductId),
        resolvedBy,
        resolvedAt: now,
        resolutionNote: note,
      });
      if (!claimed) throw AppError.conflict('Someone resolved this review a moment ago.');
      try {
        await this.catalogue.merge(removeId, input.keepProductId, actor);
      } catch (error) {
        await this.reviews.reopen(review._id);
        throw error;
      }
    }

    await this.audit.record(actor, {
      action: 'match_review.resolved',
      entityType: 'match_review',
      entityId: review._id,
      previous: { name: pairName, status: 'pending' },
      next: {
        name: pairName,
        status: input.decision === 'merge' ? 'merged' : 'distinct',
        keptProductId: input.decision === 'merge' ? (input.keepProductId ?? null) : null,
        note,
      },
    });
    return this.get(id);
  }

  /**
   * Checks every active product against the catalogue and raises a review for each probable
   * duplicate pair not seen before. Identities built by older normalisation rules are refreshed
   * first. Runs as a background job (nightly and on demand).
   */
  async runDuplicateScan(batchSize = 200): Promise<DuplicateScanReport> {
    const startedAt = this.clock();
    let afterId: Types.ObjectId | null = null;
    let checked = 0;
    let reviewsRaised = 0;
    let identitiesRefreshed = 0;
    for (;;) {
      const batch = await this.products.findActiveBatch(afterId, batchSize);
      if (batch.length === 0) break;
      for (const record of batch) {
        let product = record;
        if (product.identity.version !== NORMALIZATION_VERSION) {
          product = await this.catalogue.refreshIdentity(product);
          identitiesRefreshed += 1;
        }
        reviewsRaised += await this.catalogue.raiseDuplicateReviews(product, 'duplicate_scan');
        checked += 1;
      }
      afterId = batch[batch.length - 1]!._id;
    }
    return { checked, reviewsRaised, identitiesRefreshed, startedAt: startedAt.toISOString(), finishedAt: this.clock().toISOString() };
  }

  private async findOrThrow(id: string): Promise<MatchReviewRecord> {
    const review = await this.reviews.findById(id);
    if (!review) throw AppError.notFound('Review not found');
    return review;
  }

  private async toListItems(records: MatchReviewRecord[]): Promise<MatchReviewListItemDto[]> {
    const ids = [...new Map(records.flatMap((record) => [record.productId, record.candidateId]).map((id) => [id.toString(), id])).values()];
    const products = new Map((await this.products.findByIds(ids)).map((product) => [product._id.toString(), product]));
    return records.map((record) => ({
      id: record._id.toString(),
      status: record.status,
      verdict: record.verdict,
      score: record.score,
      source: record.source,
      product: summary(products.get(record.productId.toString())),
      candidate: summary(products.get(record.candidateId.toString())),
      keptProductId: record.keptProductId ? record.keptProductId.toString() : null,
      createdAt: record.createdAt.toISOString(),
      resolvedAt: record.resolvedAt ? record.resolvedAt.toISOString() : null,
    }));
  }
}

export const matchReviewService = new MatchReviewService();
