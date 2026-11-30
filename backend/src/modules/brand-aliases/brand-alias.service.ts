import { type Request, type Response, Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requirePermission } from '../../middleware/authenticate';
import { sendSuccess } from '../../utils/api-response';
import { AppError } from '../../utils/app-error';
import { objectIdSchema } from '../../validators/common';
import { parseRequest } from '../../validators/request';
import type { ActorContext } from '../audit/actor';
import { actorFromRequest } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type MatchService, matchService } from '../catalogue/matching/match.service';
import { brandKey } from '../catalogue/normalization/identity';
import { BrandAliasModel, type BrandAliasRecord } from './brand-alias.model';

export interface BrandAliasDto {
  id: string;
  alias: string;
  brand: string;
  createdAt: string;
}

function toDto(record: BrandAliasRecord): BrandAliasDto {
  return { id: record._id.toString(), alias: record.alias, brand: record.brand, createdAt: record.createdAt.toISOString() };
}

/** Other spellings of catalogue brands, used when matching retailer listings (OPEN_QUESTIONS #35). */
export class BrandAliasService {
  constructor(
    private readonly matcher: MatchService = matchService,
    private readonly audit: AuditService = auditService,
  ) {}

  async list(): Promise<BrandAliasDto[]> {
    const records = await BrandAliasModel.find({}).sort({ brand: 1, alias: 1 }).lean<BrandAliasRecord[]>().exec();
    return records.map(toDto);
  }

  async create(input: { alias: string; brand: string }, actor: ActorContext): Promise<BrandAliasDto> {
    const aliasKey = brandKey(input.alias);
    const canonicalKey = brandKey(input.brand);
    if (!aliasKey) throw AppError.invalidField('body.alias', 'Enter the other spelling');
    if (!canonicalKey) throw AppError.invalidField('body.brand', 'Enter the brand as the catalogue spells it');
    if (aliasKey === canonicalKey) throw AppError.invalidField('body.alias', 'This is the same spelling as the brand');
    if (await BrandAliasModel.exists({ brandKey: aliasKey })) {
      throw AppError.invalidField('body.alias', 'This spelling is itself the main spelling of a brand with aliases');
    }
    if (await BrandAliasModel.exists({ aliasKey: canonicalKey })) {
      throw AppError.invalidField('body.brand', 'This brand is itself an alias: use the brand it points to');
    }
    let created: BrandAliasRecord;
    try {
      created = (
        await BrandAliasModel.create({
          alias: input.alias,
          aliasKey,
          brand: input.brand,
          brandKey: canonicalKey,
          createdBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
        })
      ).toObject<BrandAliasRecord>();
    } catch (error) {
      if ((error as { code?: unknown }).code === 11000) throw AppError.conflict(`"${input.alias}" is already an alias.`);
      throw error;
    }
    this.matcher.invalidateBrandCache();
    await this.audit.record(actor, { action: 'brand_alias.created', entityType: 'brand_alias', entityId: created._id, next: { name: `${created.alias} → ${created.brand}` } });
    return toDto(created);
  }

  async delete(id: string, actor: ActorContext): Promise<void> {
    const record = await BrandAliasModel.findById(id).lean<BrandAliasRecord>().exec();
    if (!record) throw AppError.notFound('Alias not found');
    await BrandAliasModel.deleteOne({ _id: record._id }).exec();
    this.matcher.invalidateBrandCache();
    await this.audit.record(actor, { action: 'brand_alias.deleted', entityType: 'brand_alias', entityId: record._id, previous: { name: `${record.alias} → ${record.brand}` } });
  }
}

export const brandAliasService = new BrandAliasService();

const createRequestSchema = z.object({
  body: z
    .object({
      alias: z.string({ error: 'Enter the other spelling' }).trim().min(1).max(80),
      brand: z.string({ error: 'Enter the brand' }).trim().min(1).max(80),
    })
    .strict(),
});
const idParamsSchema = z.object({ params: z.object({ aliasId: objectIdSchema }) });

/** Mounted under /admin/brand-aliases. */
export const adminBrandAliasRoutes = Router();
adminBrandAliasRoutes.get('/', requirePermission('products:read'), async (_req: Request, res: Response) => {
  sendSuccess(res, await brandAliasService.list());
});
adminBrandAliasRoutes.post('/', requirePermission('products:write'), async (req: Request, res: Response) => {
  const { body } = parseRequest(createRequestSchema, req);
  sendSuccess(res, await brandAliasService.create(body, actorFromRequest(req)), { statusCode: 201 });
});
adminBrandAliasRoutes.delete('/:aliasId', requirePermission('products:write'), async (req: Request, res: Response) => {
  const { params } = parseRequest(idParamsSchema, req);
  await brandAliasService.delete(params.aliasId, actorFromRequest(req));
  sendSuccess(res, { deleted: true });
});
