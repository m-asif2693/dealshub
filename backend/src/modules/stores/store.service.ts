import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import { distanceKm, fromGeoCoordinates, type LatLng, toGeoPoint } from '../../utils/geo';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import { normalizeNanpPhone } from '../../utils/phone';
import { normalizePostalCode, postalCodeMatchesPrefixes } from '../../utils/postal-code';
import { containsPattern } from '../../utils/regex';
import { slugify } from '../../utils/slug';
import { isValidTimeZone } from '../../utils/timezone';
import { archivedFilter } from '../../validators/fields';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import {
  type AdminLocationService,
  adminLocationService,
  type CityContext,
} from '../locations/admin-location.service';
import type { LocationContext } from '../locations/location.types';
import type { RetailerRecord } from '../retailers/retailer.model';
import { type RetailerRepository, retailerRepository } from '../retailers/retailer.repository';
import { type OpeningPeriod, periodsEqual, sortPeriods } from './opening-hours';
import { type AdminStoreDto, type StoreDto, storeAuditSnapshot, toAdminStoreDto, toStoreDto } from './store.dto';
import type { StoreAttrs, StoreHours, StoreRecord } from './store.model';
import { type StoreRepository, storeRepository } from './store.repository';

/** Coordinates further than this from the city centre are almost certainly a typo (or lat/lng swapped). */
export const MAX_DISTANCE_FROM_CITY_KM = 100;

export interface StoreHoursInput {
  periods: OpeningPeriod[];
  verified: boolean;
}

export interface StoreInput {
  retailerId: string;
  cityId: string;
  name: string;
  slug?: string | undefined;
  address: { line1: string; line2?: string | null | undefined; postalCode: string };
  coordinates?: LatLng | null | undefined;
  timezone?: string | null | undefined;
  hours?: StoreHoursInput | null | undefined;
  phone?: string | null | undefined;
  websiteUrl?: string | null | undefined;
  externalStoreId?: string | null | undefined;
  enabled: boolean;
}

export type StorePatch = Partial<StoreInput>;

export interface AdminStoreQuery {
  q?: string | undefined;
  retailerId?: string | undefined;
  cityId?: string | undefined;
  status: 'active' | 'archived' | 'all';
  enabled?: boolean | undefined;
  page: number;
  pageSize: number;
}

export interface PublicStoreQuery {
  retailer?: string | undefined;
  page: number;
  pageSize: number;
}

function duplicateKeyField(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || (error as { code?: unknown }).code !== 11000) return null;
  const pattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
  if ('externalStoreId' in pattern) return 'externalStoreId';
  if ('slug' in pattern) return 'slug';
  return 'unknown';
}

export class StoreService {
  constructor(
    private readonly stores: StoreRepository = storeRepository,
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly locations: AdminLocationService = adminLocationService,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  // ---------------------------------------------------------------- admin

  async listAdmin(query: AdminStoreQuery): Promise<{ items: AdminStoreDto[]; meta: PaginationMeta }> {
    const filter = {
      retailerId: query.retailerId ? new Types.ObjectId(query.retailerId) : undefined,
      cityId: query.cityId ? new Types.ObjectId(query.cityId) : undefined,
      namePattern: query.q ? containsPattern(query.q) : undefined,
      archived: archivedFilter(query.status),
      enabled: query.enabled,
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([this.stores.listAdmin(filter, skip, limit), this.stores.countAdmin(filter)]);
    return { items: await this.toAdminDtos(records), meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async getAdmin(id: string): Promise<AdminStoreDto> {
    const store = await this.findOrThrow(id);
    const [dto] = await this.toAdminDtos([store]);
    return dto!;
  }

  async create(input: StoreInput, actor: ActorContext): Promise<AdminStoreDto> {
    const retailer = await this.loadAssignableRetailer(input.retailerId);
    const context = await this.loadCityContext(input.cityId);
    this.assertSameCountry(retailer, context);

    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw AppError.invalidField('body.slug', 'Enter a URL name using letters and numbers');
    const now = this.clock();

    let created: StoreRecord;
    try {
      created = await this.stores.create({
        retailerId: retailer._id,
        countryId: context.country._id,
        regionId: context.region._id,
        cityId: context.city._id,
        name: input.name,
        slug,
        address: {
          line1: input.address.line1,
          line2: input.address.line2 ?? null,
          postalCode: this.validatePostalCode(input.address.postalCode, context),
        },
        location: input.coordinates ? toGeoPoint(this.validateCoordinates(input.coordinates, context)) : null,
        timezone: this.resolveTimezone(input.timezone, context),
        hours: this.buildHours(input.hours, null, actor, now),
        phone: this.normalizePhone(input.phone),
        websiteUrl: input.websiteUrl ?? null,
        externalStoreId: input.externalStoreId ?? null,
        enabled: input.enabled,
        archivedAt: null,
        createdBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
        updatedBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
      });
    } catch (error) {
      throw this.mapDuplicate(error, slug, context);
    }

    await this.audit.record(actor, {
      action: 'store.created',
      entityType: 'store',
      entityId: created._id,
      next: storeAuditSnapshot(created),
    });
    return this.getAdmin(created._id.toString());
  }

  async update(id: string, patch: StorePatch, actor: ActorContext): Promise<AdminStoreDto> {
    const existing = await this.findOrThrow(id);
    const now = this.clock();
    const set: Partial<StoreAttrs> = {};

    const retailerChanged = patch.retailerId !== undefined && patch.retailerId !== existing.retailerId.toString();
    const cityChanged = patch.cityId !== undefined && patch.cityId !== existing.cityId.toString();

    const retailer = retailerChanged
      ? await this.loadAssignableRetailer(patch.retailerId!)
      : await this.retailers.findById(existing.retailerId);
    if (!retailer) throw AppError.invalidField('body.retailerId', 'Choose a retailer');
    const context = await this.loadCityContext(cityChanged ? patch.cityId! : existing.cityId.toString());
    const previousContext = cityChanged ? await this.locations.getCityContext(existing.cityId) : context;

    if (retailerChanged || cityChanged) {
      this.assertSameCountry(retailer, context);
      set.retailerId = retailer._id;
      set.cityId = context.city._id;
      set.regionId = context.region._id;
      set.countryId = context.country._id;
    }

    if (patch.address !== undefined) {
      set.address = {
        line1: patch.address.line1,
        line2: patch.address.line2 ?? null,
        postalCode: this.validatePostalCode(patch.address.postalCode, context),
      };
    } else if (cityChanged) {
      // The existing postal code must also belong to the new city.
      this.validatePostalCode(existing.address.postalCode, context);
    }

    if (patch.coordinates !== undefined) {
      set.location = patch.coordinates ? toGeoPoint(this.validateCoordinates(patch.coordinates, context)) : null;
    } else if (cityChanged && existing.location) {
      this.validateCoordinates(fromGeoCoordinates(existing.location.coordinates), context);
    }

    if (patch.timezone !== undefined) {
      set.timezone = this.resolveTimezone(patch.timezone, context);
    } else if (cityChanged && previousContext && existing.timezone === previousContext.city.timezone) {
      // The store followed its city's time zone; keep following it.
      set.timezone = context.city.timezone;
    }

    if (patch.hours !== undefined) set.hours = this.buildHours(patch.hours, existing.hours, actor, now);
    if (patch.phone !== undefined) set.phone = this.normalizePhone(patch.phone);
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.slug !== undefined) set.slug = patch.slug;
    if (patch.websiteUrl !== undefined) set.websiteUrl = patch.websiteUrl;
    if (patch.externalStoreId !== undefined) set.externalStoreId = patch.externalStoreId;
    if (patch.enabled !== undefined) {
      if (patch.enabled && existing.archivedAt) {
        throw AppError.conflict('Archived stores cannot be enabled. Restore the store first.');
      }
      set.enabled = patch.enabled;
    }
    if (actor.userId) set.updatedBy = new Types.ObjectId(actor.userId);

    let updated: StoreRecord | null;
    try {
      updated = await this.stores.updateById(existing._id, set);
    } catch (error) {
      throw this.mapDuplicate(error, set.slug ?? existing.slug, context);
    }
    if (!updated) throw AppError.notFound('Store not found');

    await this.audit.record(actor, {
      action: 'store.updated',
      entityType: 'store',
      entityId: existing._id,
      previous: storeAuditSnapshot(existing),
      next: storeAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  async archive(id: string, actor: ActorContext): Promise<AdminStoreDto> {
    const existing = await this.findOrThrow(id);
    if (existing.archivedAt) return this.getAdmin(id);
    const updated = await this.stores.updateById(existing._id, {
      archivedAt: this.clock(),
      enabled: false,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) throw AppError.notFound('Store not found');
    await this.audit.record(actor, {
      action: 'store.archived',
      entityType: 'store',
      entityId: existing._id,
      previous: storeAuditSnapshot(existing),
      next: storeAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  async restore(id: string, actor: ActorContext): Promise<AdminStoreDto> {
    const existing = await this.findOrThrow(id);
    if (!existing.archivedAt) return this.getAdmin(id);
    const updated = await this.stores.updateById(existing._id, {
      archivedAt: null,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) throw AppError.notFound('Store not found');
    await this.audit.record(actor, {
      action: 'store.restored',
      entityType: 'store',
      entityId: existing._id,
      previous: storeAuditSnapshot(existing),
      next: storeAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  async summary(): Promise<{ total: number; enabled: number; archived: number }> {
    return this.stores.countSummary();
  }

  // ---------------------------------------------------------------- public

  /** Stores the public can see in a city: store, retailer and location all enabled, nothing archived. */
  async listForCity(location: LocationContext, query: PublicStoreQuery): Promise<{ items: StoreDto[]; meta: PaginationMeta }> {
    let retailers = await this.retailers.findVisibleByCountry(new Types.ObjectId(location.country.id));
    if (query.retailer) retailers = retailers.filter((retailer) => retailer.slug === query.retailer);
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    const retailerIds = retailers.map((retailer) => retailer._id);
    const cityId = new Types.ObjectId(location.city.id);

    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([
      this.stores.findVisibleInCity(cityId, retailerIds, skip, limit),
      this.stores.countVisibleInCity(cityId, retailerIds),
    ]);
    const items = records.flatMap((store) => {
      const retailer = retailersById.get(store.retailerId.toString());
      return retailer ? [toStoreDto(store, retailer, location)] : [];
    });
    return { items, meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async getPublic(location: LocationContext, storeSlug: string): Promise<StoreDto> {
    const retailers = await this.retailers.findVisibleByCountry(new Types.ObjectId(location.country.id));
    const store = await this.stores.findVisibleBySlug(
      new Types.ObjectId(location.city.id),
      storeSlug,
      retailers.map((retailer) => retailer._id),
    );
    const retailer = store ? retailers.find((candidate) => candidate._id.equals(store.retailerId)) : undefined;
    if (!store || !retailer) throw AppError.notFound('Store not found');
    return toStoreDto(store, retailer, location);
  }

  // ---------------------------------------------------------------- rules

  private async findOrThrow(id: string): Promise<StoreRecord> {
    const store = await this.stores.findById(id);
    if (!store) throw AppError.notFound('Store not found');
    return store;
  }

  private async loadAssignableRetailer(retailerId: string): Promise<RetailerRecord> {
    const retailer = await this.retailers.findById(retailerId);
    if (!retailer) throw AppError.invalidField('body.retailerId', 'Choose a retailer');
    if (retailer.archivedAt) {
      throw AppError.invalidField('body.retailerId', `${retailer.name} is archived. Restore it before adding stores.`);
    }
    return retailer;
  }

  private async loadCityContext(cityId: string): Promise<CityContext> {
    const context = await this.locations.getCityContext(cityId);
    if (!context) throw AppError.invalidField('body.cityId', 'Choose a city');
    return context;
  }

  private assertSameCountry(retailer: RetailerRecord, context: CityContext): void {
    if (!retailer.countryId.equals(context.country._id)) {
      throw AppError.invalidField(
        'body.cityId',
        `${context.city.name} is in ${context.country.name}, but ${retailer.name} operates in ${retailer.countryCode}. Choose a city in the retailer's country.`,
      );
    }
  }

  private validatePostalCode(input: string, context: CityContext): string {
    const label = context.country.postalCodeLabel;
    const result = normalizePostalCode(context.country.postalCodeFormat, input);
    if (!result.valid) throw AppError.invalidField('body.address.postalCode', result.reason);
    if (!postalCodeMatchesPrefixes(result.normalized, context.city.postalCodePrefixes ?? [])) {
      throw AppError.invalidField(
        'body.address.postalCode',
        `${result.normalized} is not a ${label.toLowerCase()} in ${context.city.name}`,
      );
    }
    return result.normalized;
  }

  private validateCoordinates(coordinates: LatLng, context: CityContext): LatLng {
    const centre = context.city.location?.coordinates;
    if (centre) {
      const distance = distanceKm(coordinates, fromGeoCoordinates(centre));
      if (distance > MAX_DISTANCE_FROM_CITY_KM) {
        throw AppError.invalidField(
          'body.coordinates',
          `These coordinates are ${Math.round(distance)} km from ${context.city.name}. Check the latitude and longitude (they may be swapped).`,
        );
      }
    }
    return coordinates;
  }

  private resolveTimezone(input: string | null | undefined, context: CityContext): string {
    if (!input) return context.city.timezone;
    if (!isValidTimeZone(input)) throw AppError.invalidField('body.timezone', 'Choose a valid time zone, e.g. America/Toronto');
    return input;
  }

  private normalizePhone(input: string | null | undefined): string | null {
    if (!input) return null;
    const result = normalizeNanpPhone(input);
    if (!result.valid) throw AppError.invalidField('body.phone', result.reason);
    return result.e164;
  }

  /**
   * Verified hours keep their original verification date while they stay unchanged; changed
   * hours marked as verified get a new date; unverified hours never show publicly.
   */
  private buildHours(
    input: StoreHoursInput | null | undefined,
    existing: StoreHours | null,
    actor: ActorContext,
    now: Date,
  ): StoreHours | null {
    if (!input) return null;
    const periods = sortPeriods(input.periods);
    if (!input.verified) return { periods, verifiedAt: null, verifiedBy: null };
    if (existing?.verifiedAt && periodsEqual(existing.periods, periods)) {
      return { periods, verifiedAt: existing.verifiedAt, verifiedBy: existing.verifiedBy };
    }
    return { periods, verifiedAt: now, verifiedBy: actor.userId ? new Types.ObjectId(actor.userId) : null };
  }

  private mapDuplicate(error: unknown, slug: string, context: CityContext): unknown {
    const field = duplicateKeyField(error);
    if (field === 'slug') {
      return AppError.invalidField('body.slug', `Another store in ${context.city.name} already uses the URL name "${slug}"`);
    }
    if (field === 'externalStoreId') {
      return AppError.invalidField('body.externalStoreId', 'Another store of this retailer already uses this store number');
    }
    if (field) return AppError.conflict('A store with the same details already exists');
    return error;
  }

  private async toAdminDtos(records: StoreRecord[]): Promise<AdminStoreDto[]> {
    const unique = (ids: Types.ObjectId[]) => [...new Map(ids.map((id) => [id.toString(), id])).values()];
    const [retailers, refs] = await Promise.all([
      this.retailers.findByIds(unique(records.map((record) => record.retailerId))),
      this.locations.getRefs({
        countryIds: unique(records.map((record) => record.countryId)),
        regionIds: unique(records.map((record) => record.regionId)),
        cityIds: unique(records.map((record) => record.cityId)),
      }),
    ]);
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    return records.map((record) =>
      toAdminStoreDto(record, {
        retailer: retailersById.get(record.retailerId.toString()),
        country: refs.countries.get(record.countryId.toString()),
        region: refs.regions.get(record.regionId.toString()),
        city: refs.cities.get(record.cityId.toString()),
      }),
    );
  }
}

export const storeService = new StoreService();
