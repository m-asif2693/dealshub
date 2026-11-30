import { Types } from 'mongoose';
import { logger } from '../../config/logger';
import { AppError } from '../../utils/app-error';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import { containsPattern } from '../../utils/regex';
import { slugify } from '../../utils/slug';
import { archivedFilter } from '../../validators/fields';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import { type LocationDirectory, locationDirectory } from '../locations/location-directory';
import type { LocationContext } from '../locations/location.types';
import { processLogoImage } from '../media/image';
import { getStorage, newMediaKey } from '../media/storage';
import { type StoreRepository, storeRepository } from '../stores/store.repository';
import {
  type AdminRetailerDto,
  type RetailerDto,
  type RetailerWithStoreCountDto,
  retailerAuditSnapshot,
  toAdminRetailerDto,
  toRetailerDto,
} from './retailer.dto';
import type {
  IntegrationStatus,
  LogoPermissionBasis,
  RetailerAttrs,
  RetailerRecord,
} from './retailer.model';
import { type RetailerRepository, retailerRepository } from './retailer.repository';

export interface RetailerInput {
  name: string;
  slug?: string | undefined;
  countryCode: string;
  description?: string | null | undefined;
  websiteUrl?: string | null | undefined;
  officialFlyerUrl?: string | null | undefined;
  integrationStatus: IntegrationStatus;
  integrationNotes?: string | null | undefined;
  enabled: boolean;
}

export type RetailerPatch = Partial<RetailerInput>;

export interface AdminRetailerQuery {
  q?: string | undefined;
  country?: string | undefined;
  status: 'active' | 'archived' | 'all';
  enabled?: boolean | undefined;
  integrationStatus?: IntegrationStatus | undefined;
  sort: 'name_asc' | 'updated_desc';
  page: number;
  pageSize: number;
}

export interface LogoUpload {
  file: Buffer;
  permissionBasis: LogoPermissionBasis;
  permissionNotes?: string | null | undefined;
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
}

export class RetailerService {
  constructor(
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly stores: StoreRepository = storeRepository,
    private readonly countries: CountryRepository = countryRepository,
    private readonly directory: LocationDirectory = locationDirectory,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  // ---------------------------------------------------------------- admin

  async listAdmin(query: AdminRetailerQuery): Promise<{ items: AdminRetailerDto[]; meta: PaginationMeta }> {
    const country = query.country ? await this.countries.findByCode(query.country) : null;
    if (query.country && !country) {
      return { items: [], meta: buildPaginationMeta(query.page, query.pageSize, 0) };
    }
    const filter = {
      countryId: country?._id,
      namePattern: query.q ? containsPattern(query.q) : undefined,
      archived: archivedFilter(query.status),
      enabled: query.enabled,
      integrationStatus: query.integrationStatus,
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([
      this.retailers.listAdmin(filter, query.sort, skip, limit),
      this.retailers.countAdmin(filter),
    ]);
    return { items: await this.toAdminDtos(records), meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async getAdmin(id: string): Promise<AdminRetailerDto> {
    const retailer = await this.findOrThrow(id);
    const [dto] = await this.toAdminDtos([retailer]);
    return dto!;
  }

  async create(input: RetailerInput, actor: ActorContext): Promise<AdminRetailerDto> {
    const country = await this.countries.findByCode(input.countryCode);
    if (!country) throw AppError.invalidField('body.countryCode', 'Choose a country');

    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw AppError.invalidField('body.slug', 'Enter a URL name using letters and numbers');

    let created: RetailerRecord;
    try {
      created = await this.retailers.create({
        name: input.name,
        slug,
        description: input.description ?? null,
        websiteUrl: input.websiteUrl ?? null,
        officialFlyerUrl: input.officialFlyerUrl ?? null,
        countryId: country._id,
        countryCode: country.code,
        currencyCode: country.currencyCode,
        logo: null,
        integrationStatus: input.integrationStatus,
        integrationNotes: input.integrationNotes ?? null,
        enabled: input.enabled,
        archivedAt: null,
        createdBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
        updatedBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw AppError.invalidField('body.slug', `Another retailer in ${country.name} already uses the URL name "${slug}"`);
      }
      throw error;
    }

    await this.audit.record(actor, {
      action: 'retailer.created',
      entityType: 'retailer',
      entityId: created._id,
      next: retailerAuditSnapshot(created),
    });
    return this.getAdmin(created._id.toString());
  }

  async update(id: string, patch: RetailerPatch, actor: ActorContext): Promise<AdminRetailerDto> {
    const existing = await this.findOrThrow(id);
    const set: Partial<RetailerAttrs> = {};

    if (patch.name !== undefined) set.name = patch.name;
    if (patch.slug !== undefined) set.slug = patch.slug;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.websiteUrl !== undefined) set.websiteUrl = patch.websiteUrl;
    if (patch.officialFlyerUrl !== undefined) set.officialFlyerUrl = patch.officialFlyerUrl;
    if (patch.integrationNotes !== undefined) set.integrationNotes = patch.integrationNotes;
    if (patch.integrationStatus !== undefined) set.integrationStatus = patch.integrationStatus;

    if (patch.enabled !== undefined) {
      if (patch.enabled && existing.archivedAt) {
        throw AppError.conflict('Archived retailers cannot be enabled. Restore the retailer first.');
      }
      set.enabled = patch.enabled;
    }

    if (patch.countryCode !== undefined && patch.countryCode !== existing.countryCode) {
      const country = await this.countries.findByCode(patch.countryCode);
      if (!country) throw AppError.invalidField('body.countryCode', 'Choose a country');
      const storeCount = await this.stores.countByRetailer(existing._id);
      if (storeCount > 0) {
        throw AppError.invalidField(
          'body.countryCode',
          `The country cannot change while the retailer has stores (${storeCount}). Its stores are in ${existing.countryCode}.`,
        );
      }
      set.countryId = country._id;
      set.countryCode = country.code;
      set.currencyCode = country.currencyCode;
    }

    if (actor.userId) set.updatedBy = new Types.ObjectId(actor.userId);

    let updated: RetailerRecord | null;
    try {
      updated = await this.retailers.updateById(existing._id, set);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw AppError.invalidField('body.slug', `Another retailer in this country already uses the URL name "${set.slug}"`);
      }
      throw error;
    }
    if (!updated) throw AppError.notFound('Retailer not found');

    await this.audit.record(actor, {
      action: 'retailer.updated',
      entityType: 'retailer',
      entityId: existing._id,
      previous: retailerAuditSnapshot(existing),
      next: retailerAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  /** Retires a retailer: hidden from the public site together with all of its stores. */
  async archive(id: string, actor: ActorContext): Promise<AdminRetailerDto> {
    const existing = await this.findOrThrow(id);
    if (existing.archivedAt) return this.getAdmin(id);
    const updated = await this.retailers.updateById(existing._id, {
      archivedAt: this.clock(),
      enabled: false,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) throw AppError.notFound('Retailer not found');
    await this.audit.record(actor, {
      action: 'retailer.archived',
      entityType: 'retailer',
      entityId: existing._id,
      previous: retailerAuditSnapshot(existing),
      next: retailerAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  /** Brings an archived retailer back, still disabled until an admin enables it. */
  async restore(id: string, actor: ActorContext): Promise<AdminRetailerDto> {
    const existing = await this.findOrThrow(id);
    if (!existing.archivedAt) return this.getAdmin(id);
    const updated = await this.retailers.updateById(existing._id, {
      archivedAt: null,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) throw AppError.notFound('Retailer not found');
    await this.audit.record(actor, {
      action: 'retailer.restored',
      entityType: 'retailer',
      entityId: existing._id,
      previous: retailerAuditSnapshot(existing),
      next: retailerAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  /** Permanent deletion, only for retailers that never got any stores (e.g. created by mistake). */
  async delete(id: string, actor: ActorContext): Promise<void> {
    const existing = await this.findOrThrow(id);
    const storeCount = await this.stores.countByRetailer(existing._id);
    if (storeCount > 0) {
      throw AppError.conflict(
        `This retailer has ${storeCount} store${storeCount === 1 ? '' : 's'} and cannot be deleted. Archive it instead.`,
      );
    }
    await this.retailers.deleteById(existing._id);
    if (existing.logo) await this.deleteStoredLogo(existing.logo.key);
    await this.audit.record(actor, {
      action: 'retailer.deleted',
      entityType: 'retailer',
      entityId: existing._id,
      previous: retailerAuditSnapshot(existing),
    });
  }

  async uploadLogo(id: string, upload: LogoUpload, actor: ActorContext): Promise<AdminRetailerDto> {
    const existing = await this.findOrThrow(id);
    const image = await processLogoImage(upload.file);
    const key = newMediaKey('retailer-logos', 'webp');
    await getStorage().put(key, image.data, image.contentType);

    const updated = await this.retailers.updateById(existing._id, {
      logo: {
        key,
        contentType: image.contentType,
        width: image.width,
        height: image.height,
        bytes: image.bytes,
        permissionBasis: upload.permissionBasis,
        permissionNotes: upload.permissionNotes ?? null,
        uploadedBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
        uploadedAt: this.clock(),
      },
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) {
      await this.deleteStoredLogo(key);
      throw AppError.notFound('Retailer not found');
    }
    if (existing.logo) await this.deleteStoredLogo(existing.logo.key);

    await this.audit.record(actor, {
      action: 'retailer.logo_uploaded',
      entityType: 'retailer',
      entityId: existing._id,
      previous: { logo: existing.logo ? { key: existing.logo.key } : null },
      next: {
        logo: { key, width: image.width, height: image.height, bytes: image.bytes, permissionBasis: upload.permissionBasis },
      },
    });
    return this.getAdmin(id);
  }

  async removeLogo(id: string, actor: ActorContext): Promise<AdminRetailerDto> {
    const existing = await this.findOrThrow(id);
    if (!existing.logo) return this.getAdmin(id);
    await this.retailers.updateById(existing._id, {
      logo: null,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    await this.deleteStoredLogo(existing.logo.key);
    await this.audit.record(actor, {
      action: 'retailer.logo_removed',
      entityType: 'retailer',
      entityId: existing._id,
      previous: { logo: { key: existing.logo.key, permissionBasis: existing.logo.permissionBasis } },
      next: { logo: null },
    });
    return this.getAdmin(id);
  }

  async summary(): Promise<{ total: number; enabled: number; archived: number }> {
    return this.retailers.countSummary();
  }

  // ---------------------------------------------------------------- public

  /** Retailers with at least one visible store in the city, with their store counts. */
  async listForCity(location: LocationContext): Promise<RetailerWithStoreCountDto[]> {
    const retailers = await this.retailers.findVisibleByCountry(new Types.ObjectId(location.country.id));
    const counts = await this.stores.countVisibleByRetailerInCity(
      new Types.ObjectId(location.city.id),
      retailers.map((retailer) => retailer._id),
    );
    return retailers
      .filter((retailer) => (counts.get(retailer._id.toString()) ?? 0) > 0)
      .map((retailer) => ({ ...toRetailerDto(retailer), storeCount: counts.get(retailer._id.toString()) ?? 0 }));
  }

  async getPublic(countrySlug: string, retailerSlug: string): Promise<RetailerDto> {
    const country = await this.directory.getCountry(countrySlug);
    const retailer = await this.retailers.findByCountryAndSlug(new Types.ObjectId(country.dto.id), retailerSlug);
    if (!retailer?.enabled || retailer.archivedAt) throw AppError.notFound('Retailer not found');
    return toRetailerDto(retailer);
  }

  // ---------------------------------------------------------------- helpers

  private async findOrThrow(id: string): Promise<RetailerRecord> {
    const retailer = await this.retailers.findById(id);
    if (!retailer) throw AppError.notFound('Retailer not found');
    return retailer;
  }

  private async toAdminDtos(records: RetailerRecord[]): Promise<AdminRetailerDto[]> {
    const ids = records.map((record) => record._id);
    const countryIds = [...new Map(records.map((record) => [record.countryId.toString(), record.countryId])).values()];
    const [storeCounts, countries] = await Promise.all([
      this.stores.countByRetailerIds(ids),
      this.countries.findByIds(countryIds),
    ]);
    const countriesById = new Map(countries.map((country) => [country._id.toString(), country]));
    return records.map((record) =>
      toAdminRetailerDto(record, countriesById.get(record.countryId.toString()), storeCounts.get(record._id.toString()) ?? 0),
    );
  }

  private async deleteStoredLogo(key: string): Promise<void> {
    try {
      await getStorage().delete(key);
    } catch (err) {
      // An orphaned file is harmless; never fail the request over it.
      logger.warn({ err, key }, 'Failed to delete a replaced retailer logo');
    }
  }
}

export const retailerService = new RetailerService();
