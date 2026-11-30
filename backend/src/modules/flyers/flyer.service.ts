import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import { containsPattern } from '../../utils/regex';
import { slugify } from '../../utils/slug';
import { addDaysToIsoDate, startOfZonedDay } from '../../utils/zoned-time';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type CityRepository, cityRepository } from '../cities/city.repository';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import { resolveValidity } from '../deals/deal-rules';
import { type DealRepository, dealRepository } from '../deals/deal.repository';
import { type OfferAreaInput, resolveOfferArea } from '../deals/offer-area';
import { type LocationService, locationService } from '../locations/location.service';
import type { LocationContext } from '../locations/location.types';
import { processFlyerPage } from '../media/image';
import { getStorage, newMediaKey, thumbnailKey } from '../media/storage';
import { logger } from '../../config/logger';
import { type RegionRepository, regionRepository } from '../regions/region.repository';
import type { RetailerRecord } from '../retailers/retailer.model';
import { type RetailerRepository, retailerRepository } from '../retailers/retailer.repository';
import type { SourceRecord } from '../sources/source.model';
import { type SourceRepository, sourceRepository } from '../sources/source.repository';
import { TRUSTED_FEED_METHODS } from '../sources/source-rules';
import type { StoreRecord } from '../stores/store.model';
import { type StoreRepository, storeRepository } from '../stores/store.repository';
import { type UserRepository, userRepository } from '../users/user.repository';
import {
  canApplyFlyerAction,
  type FlyerAction,
  FLYER_ACTIONS,
  type FlyerStatus,
  type FlyerTiming,
  flyerTiming,
  historicalAccessAllowed,
  isoWeekDates,
  isoWeekOf,
  MAX_FLYER_DAYS,
  MAX_FLYER_PAGES,
  viewerAllowed,
  viewerProblems,
} from './flyer-rules';
import {
  type AdminFlyerDto,
  type FlyerDetailDto,
  type FlyerDto,
  flyerAuditSnapshot,
  flyerPagePath,
  sourcePermissionSummary,
  toFlyerDetailDto,
  toFlyerDto,
  toFlyerPageDto,
} from './flyer.dto';
import type { FlyerAttrs, FlyerPage, FlyerRecord, FlyerStatusChange } from './flyer.model';
import { type FlyerPublicFilter, type FlyerRepository, flyerRepository } from './flyer.repository';

export interface FlyerInput extends OfferAreaInput {
  retailerId: string;
  title: string;
  flyerUrl: string;
  documentUrl?: string | null | undefined;
  startDate: string;
  expiryDate: string;
  sourceId?: string | null | undefined;
  notes?: string | null | undefined;
}

export type FlyerPatch = Partial<Omit<FlyerInput, 'retailerId'>>;

export interface AdminFlyerQuery {
  status: FlyerStatus | 'all';
  timing?: FlyerTiming | undefined;
  retailerId?: string | undefined;
  sourceId?: string | undefined;
  q?: string | undefined;
  page: number;
  pageSize: number;
}

export interface PublicFlyerQuery {
  retailer?: string | undefined;
  store?: string | undefined;
  week?: string | undefined;
  timing?: FlyerTiming | undefined;
  page: number;
  pageSize: number;
}

export interface FlyerFacetsDto {
  retailers: { slug: string; name: string; count: number }[];
  stores: { slug: string; name: string; retailerName: string }[];
  /** ISO weeks with at least one flyer ("2026-W48"), with their Monday and Sunday. */
  weeks: { week: string; first: string; last: string }[];
}

/** A flyer sent by a collector for an approved source (place already resolved). */
export interface CollectedFlyerInput extends OfferAreaInput {
  externalId: string;
  title: string;
  flyerUrl: string;
  documentUrl: string | null;
  startDate: string;
  expiryDate: string;
  observedAt: Date;
}

export type CollectedFlyerOutcome = 'created' | 'updated' | 'unchanged';

const ACTION_AUDIT = { publish: 'flyer.published', withdraw: 'flyer.withdrawn', verify: 'flyer.verified' } as const;
const STATUS_AFTER: Record<FlyerAction, FlyerStatus | null> = { publish: 'published', withdraw: 'withdrawn', verify: null };

function toObjectId(id: string): Types.ObjectId {
  return new Types.ObjectId(id);
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
}

/** Deletes both renditions of a page. Never throws: an orphaned file is harmless, a failed request is not. */
async function deletePageFiles(page: Pick<FlyerPage, 'key'>, context: string): Promise<void> {
  const storage = getStorage();
  for (const key of [page.key, thumbnailKey(page.key)]) {
    try {
      await storage.delete(key);
    } catch (err) {
      logger.warn({ err, key, context }, 'Failed to delete a flyer page file');
    }
  }
}

type PreparedFlyer = Pick<
  FlyerAttrs,
  | 'retailerId'
  | 'scope'
  | 'storeId'
  | 'countryId'
  | 'countryCode'
  | 'regionId'
  | 'cityIds'
  | 'timezone'
  | 'title'
  | 'flyerUrl'
  | 'documentUrl'
  | 'startDate'
  | 'expiryDate'
  | 'startsAt'
  | 'expiresAt'
  | 'currencyCode'
  | 'sourceId'
  | 'notes'
>;

/**
 * Weekly flyers (spec 11): staff record a retailer's flyer with the link to the original, add its
 * pages where the source's permission allows it, publish and withdraw it. Offers are taken from a
 * flyer through the deal form (deals keep the flyer reference). Collected flyers arrive through the
 * collection pipeline.
 */
export class FlyerService {
  constructor(
    private readonly flyers: FlyerRepository = flyerRepository,
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly stores: StoreRepository = storeRepository,
    private readonly cities: CityRepository = cityRepository,
    private readonly regions: RegionRepository = regionRepository,
    private readonly countries: CountryRepository = countryRepository,
    private readonly sources: SourceRepository = sourceRepository,
    private readonly deals: DealRepository = dealRepository,
    private readonly users: UserRepository = userRepository,
    private readonly locations: LocationService = locationService,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  // ================================================================ admin

  async listAdmin(query: AdminFlyerQuery): Promise<{ items: AdminFlyerDto[]; meta: PaginationMeta; counts: Record<FlyerStatus, number> }> {
    const filter = {
      status: query.status === 'all' ? undefined : query.status,
      timing: query.timing,
      now: this.clock(),
      retailerId: query.retailerId ? toObjectId(query.retailerId) : undefined,
      sourceId: query.sourceId ? toObjectId(query.sourceId) : undefined,
      titlePattern: query.q ? containsPattern(query.q) : undefined,
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total, counts] = await Promise.all([
      this.flyers.listAdmin(filter, skip, limit),
      this.flyers.countAdmin(filter),
      this.flyers.countByStatus(),
    ]);
    return { items: await this.toAdminDtos(records), meta: buildPaginationMeta(query.page, query.pageSize, total), counts };
  }

  async getAdmin(id: string): Promise<AdminFlyerDto> {
    const [dto] = await this.toAdminDtos([await this.findOrThrow(id)]);
    return dto!;
  }

  async summary(): Promise<Record<FlyerStatus, number> & { current: number }> {
    const [counts, current] = await Promise.all([this.flyers.countByStatus(), this.flyers.countPublishedCurrent(this.clock())]);
    return { ...counts, current };
  }

  /** Records a flyer as a draft; it is public once published. */
  async create(input: FlyerInput, actor: ActorContext): Promise<AdminFlyerDto> {
    const now = this.clock();
    const { fields, retailer } = await this.prepare(input, null, now);
    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const created = await this.createWithUniqueSlug(retailer, {
      ...fields,
      externalId: null,
      syncRunId: null,
      pages: [],
      status: 'draft',
      statusHistory: [{ status: 'draft', at: now, by: userId, note: 'Recorded' }],
      publishedAt: null,
      lastVerifiedAt: null,
      verifiedBy: null,
      createdBy: userId,
      updatedBy: userId,
    });
    await this.audit.record(actor, { action: 'flyer.created', entityType: 'flyer', entityId: created._id, next: flyerAuditSnapshot(created) });
    return this.getAdmin(created._id.toString());
  }

  /** Edits a flyer's details. Its retailer never changes; its public address (slug) stays the same. */
  async update(id: string, patch: FlyerPatch, actor: ActorContext): Promise<AdminFlyerDto> {
    const existing = await this.findOrThrow(id);
    const now = this.clock();
    const merged: FlyerInput = { ...this.toInput(existing), ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) };
    const { fields } = await this.prepare(merged, existing, now);
    const changed = JSON.stringify(flyerAuditSnapshot({ ...existing, ...fields })) !== JSON.stringify(flyerAuditSnapshot(existing));
    if (!changed) return this.getAdmin(id);
    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const updated = await this.flyers.update(existing._id, { ...fields, updatedBy: userId });
    if (!updated) throw AppError.notFound('Flyer not found');
    await this.audit.record(actor, {
      action: 'flyer.updated',
      entityType: 'flyer',
      entityId: existing._id,
      previous: flyerAuditSnapshot(existing),
      next: flyerAuditSnapshot(updated),
    });
    return this.getAdmin(id);
  }

  /** publish (draft or withdrawn), withdraw (with a reason), verify (checked against the original again). */
  async act(id: string, action: FlyerAction, note: string | null, actor: ActorContext): Promise<AdminFlyerDto> {
    const existing = await this.findOrThrow(id);
    if (!canApplyFlyerAction(action, existing.status)) {
      throw AppError.conflict(`A ${existing.status} flyer cannot be ${action === 'publish' ? 'published' : action === 'withdraw' ? 'withdrawn' : 'verified'}.`);
    }
    if (action === 'withdraw' && !note) throw AppError.invalidField('body.note', 'Give the reason for withdrawing this flyer');
    const now = this.clock();
    if (action === 'publish') {
      if (existing.expiresAt <= now) throw AppError.conflict('This flyer has already ended, so it cannot be published.');
      await this.assertPublishable(existing);
    }
    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const set: Partial<FlyerAttrs> = { updatedBy: userId };
    if (action === 'publish' || action === 'verify') {
      set.lastVerifiedAt = now;
      set.verifiedBy = userId;
    }
    if (action === 'publish') set.publishedAt = existing.publishedAt ?? now;
    const nextStatus = STATUS_AFTER[action];
    let updated: FlyerRecord | null;
    if (nextStatus) {
      set.status = nextStatus;
      const history: FlyerStatusChange = { status: nextStatus, at: now, by: userId, note: note ?? (action === 'publish' ? 'Published' : null) };
      updated = await this.flyers.transition(existing._id, [existing.status], set, history);
    } else {
      updated = await this.flyers.update(existing._id, set);
    }
    if (!updated) throw AppError.conflict('Someone changed this flyer a moment ago. Reload and try again.');
    await this.audit.record(actor, {
      action: ACTION_AUDIT[action],
      entityType: 'flyer',
      entityId: existing._id,
      previous: { name: existing.title, status: existing.status, lastVerifiedAt: existing.lastVerifiedAt?.toISOString() ?? null },
      next: { name: updated.title, status: updated.status, lastVerifiedAt: updated.lastVerifiedAt?.toISOString() ?? null, note },
    });
    return this.getAdmin(id);
  }

  /** Deletes a flyer recorded by mistake: never published and no offers taken from it. */
  async delete(id: string, actor: ActorContext): Promise<void> {
    const existing = await this.findOrThrow(id);
    if (existing.publishedAt) throw AppError.conflict('Published flyers are kept as the record of where offers came from. Withdraw it instead.');
    const dealCounts = (await this.deals.countByFlyerIds([existing._id])).get(existing._id.toString()) ?? {};
    const deals = Object.values(dealCounts).reduce((sum, count) => sum + (count ?? 0), 0);
    if (deals > 0) throw AppError.conflict(`${deals} deal${deals === 1 ? ' was' : 's were'} taken from this flyer. Withdraw it instead.`);
    await this.flyers.deleteById(existing._id);
    for (const page of existing.pages) await deletePageFiles(page, 'flyer deleted');
    await this.audit.record(actor, { action: 'flyer.deleted', entityType: 'flyer', entityId: existing._id, previous: flyerAuditSnapshot(existing) });
  }

  // ================================================================ pages

  /** Adds a page image. Only for flyers whose source permits redistribution (spec 11.2). */
  async addPage(id: string, file: Buffer, actor: ActorContext): Promise<AdminFlyerDto> {
    const existing = await this.findOrThrow(id);
    const source = existing.sourceId ? await this.sources.findById(existing.sourceId) : null;
    if (!viewerAllowed(source?.permission ?? null)) {
      throw AppError.conflict(`Flyer pages can't be stored: ${viewerProblems(source?.name ?? null, source?.permission ?? null).join('; ')}.`);
    }
    if (existing.pages.length >= MAX_FLYER_PAGES) throw AppError.conflict(`A flyer has at most ${MAX_FLYER_PAGES} pages.`);
    const processed = await processFlyerPage(file);
    const key = newMediaKey('flyer-pages', 'webp');
    const storage = getStorage();
    await storage.put(key, processed.main.data, processed.main.contentType);
    try {
      await storage.put(thumbnailKey(key), processed.thumbnail.data, processed.thumbnail.contentType);
    } catch (error) {
      await deletePageFiles({ key }, 'thumbnail upload failed');
      throw error;
    }
    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const page: Omit<FlyerPage, '_id'> = {
      key,
      width: processed.main.width,
      height: processed.main.height,
      bytes: processed.main.bytes,
      thumbnailWidth: processed.thumbnail.width,
      thumbnailHeight: processed.thumbnail.height,
      uploadedBy: userId,
      uploadedAt: this.clock(),
    };
    const updated = await this.flyers.addPage(existing._id, page, userId);
    if (!updated) {
      await deletePageFiles({ key }, 'flyer page limit reached or flyer vanished');
      throw AppError.conflict(`A flyer has at most ${MAX_FLYER_PAGES} pages.`);
    }
    await this.audit.record(actor, {
      action: 'flyer.page_added',
      entityType: 'flyer',
      entityId: existing._id,
      previous: { name: existing.title, pageCount: existing.pages.length },
      next: { name: existing.title, pageCount: updated.pages.length, key },
    });
    return this.getAdmin(id);
  }

  async removePage(id: string, pageId: string, actor: ActorContext): Promise<AdminFlyerDto> {
    const existing = await this.findOrThrow(id);
    const page = existing.pages.find((candidate) => candidate._id.equals(pageId));
    if (!page) throw AppError.notFound('Page not found');
    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const updated = await this.flyers.removePage(existing._id, page._id, userId);
    if (!updated) throw AppError.notFound('Page not found');
    await deletePageFiles(page, 'flyer page removed');
    await this.audit.record(actor, {
      action: 'flyer.page_removed',
      entityType: 'flyer',
      entityId: existing._id,
      previous: { name: existing.title, pageCount: existing.pages.length, key: page.key },
      next: { name: existing.title, pageCount: updated.pages.length },
    });
    return this.getAdmin(id);
  }

  /** Puts the pages in the given order (every current page exactly once). */
  async reorderPages(id: string, pageIds: string[], actor: ActorContext): Promise<AdminFlyerDto> {
    const existing = await this.findOrThrow(id);
    const byId = new Map(existing.pages.map((page) => [page._id.toString(), page]));
    if (pageIds.length !== existing.pages.length || new Set(pageIds).size !== pageIds.length || pageIds.some((pageId) => !byId.has(pageId))) {
      throw AppError.conflict('The pages changed a moment ago. Reload and try again.');
    }
    const userId = actor.userId ? toObjectId(actor.userId) : null;
    const ordered = pageIds.map((pageId) => byId.get(pageId)!);
    const updated = await this.flyers.reorderPages(
      existing._id,
      existing.pages.map((page) => page._id),
      ordered,
      userId,
    );
    if (!updated) throw AppError.conflict('The pages changed a moment ago. Reload and try again.');
    await this.audit.record(actor, {
      action: 'flyer.pages_reordered',
      entityType: 'flyer',
      entityId: existing._id,
      previous: { name: existing.title, order: existing.pages.map((page) => page._id.toString()) },
      next: { name: existing.title, order: pageIds },
    });
    return this.getAdmin(id);
  }

  // ================================================================ collected flyers

  /**
   * A flyer sent by a collector (Phase 5 pipeline). New flyers are drafts unless the source may
   * publish without review; a flyer seen again is updated and re-verified. Withdrawn flyers stay
   * withdrawn (people's decisions stand).
   */
  async saveCollected(source: SourceRecord, retailer: RetailerRecord, syncRunId: Types.ObjectId, input: CollectedFlyerInput): Promise<{ outcome: CollectedFlyerOutcome; flyerId: string }> {
    const now = this.clock();
    const existing = await this.flyers.findBySourceAndExternalId(source._id, input.externalId);
    const observedAt = input.observedAt > now ? now : input.observedAt;
    const flyerInput: FlyerInput = {
      retailerId: retailer._id.toString(),
      scope: input.scope,
      storeId: input.storeId ?? null,
      cityId: input.cityId ?? null,
      regionId: input.regionId ?? null,
      title: input.title,
      flyerUrl: input.flyerUrl,
      documentUrl: input.documentUrl,
      startDate: input.startDate,
      expiryDate: input.expiryDate,
      sourceId: source._id.toString(),
      notes: existing?.notes ?? null,
    };

    if (existing) {
      if (existing.status === 'withdrawn') return { outcome: 'unchanged', flyerId: existing._id.toString() };
      const { fields } = await this.prepare(flyerInput, existing, now);
      const changed = JSON.stringify(flyerAuditSnapshot({ ...existing, ...fields })) !== JSON.stringify(flyerAuditSnapshot(existing));
      const set: Partial<FlyerAttrs> = { ...fields, syncRunId };
      if (existing.status === 'published' && (!existing.lastVerifiedAt || existing.lastVerifiedAt < observedAt)) {
        set.lastVerifiedAt = observedAt;
        set.verifiedBy = null;
      }
      await this.flyers.update(existing._id, set);
      return { outcome: changed ? 'updated' : 'unchanged', flyerId: existing._id.toString() };
    }

    const { fields } = await this.prepare(flyerInput, null, now);
    const publish = source.publishWithoutReview && TRUSTED_FEED_METHODS.includes(source.collectionMethod);
    const status: FlyerStatus = publish ? 'published' : 'draft';
    try {
      const created = await this.createWithUniqueSlug(retailer, {
        ...fields,
        externalId: input.externalId,
        syncRunId,
        pages: [],
        status,
        statusHistory: [{ status, at: now, by: null, note: publish ? `Collected from ${source.name}` : `Collected from ${source.name}; waiting to be published` }],
        publishedAt: publish ? now : null,
        lastVerifiedAt: publish ? observedAt : null,
        verifiedBy: null,
        createdBy: null,
        updatedBy: null,
      });
      return { outcome: 'created', flyerId: created._id.toString() };
    } catch (error) {
      // The same flyer arrived twice at once: the first one wins.
      if (!isDuplicateKeyError(error)) throw error;
      const twin = await this.flyers.findBySourceAndExternalId(source._id, input.externalId);
      if (!twin) throw error;
      return { outcome: 'unchanged', flyerId: twin._id.toString() };
    }
  }

  // ================================================================ public

  /** A city's published flyers: current and upcoming by default; expired ones only where permitted. */
  async listPublic(location: LocationContext, query: PublicFlyerQuery): Promise<{ items: FlyerDto[]; meta: PaginationMeta }> {
    const filter = await this.publicFilter(location, query.timing ? [query.timing] : ['current', 'upcoming']);
    await this.applyPublicFilters(filter, location, query);
    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([this.flyers.listPublic(filter, skip, limit), this.flyers.countPublic(filter)]);
    return { items: await this.toPublicDtos(records, location, filter.now), meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  /** Filter choices for a city's flyer page: retailers and weeks with flyers, and the city's stores. */
  async facets(location: LocationContext): Promise<FlyerFacetsDto> {
    const filter = await this.publicFilter(location, ['current', 'upcoming', 'expired']);
    const rows = await this.flyers.facetRows(filter);
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.retailerId.toString(), (counts.get(row.retailerId.toString()) ?? 0) + 1);
    const retailers = await this.retailers.findByIds([...counts.keys()].map(toObjectId));
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    const stores = await this.stores.findVisibleInCity(toObjectId(location.city.id), retailers.map((retailer) => retailer._id), 0, 200);

    const weeks = new Set<string>();
    for (const row of rows) {
      for (let day = row.startDate, guard = 0; day <= row.expiryDate && guard <= MAX_FLYER_DAYS; day = addDaysToIsoDate(day, 1), guard += 1) weeks.add(isoWeekOf(day));
    }
    return {
      retailers: [...counts.entries()]
        .map(([id, count]) => ({ retailer: retailersById.get(id), count }))
        .filter((row): row is { retailer: RetailerRecord; count: number } => !!row.retailer)
        .map(({ retailer, count }) => ({ slug: retailer.slug, name: retailer.name, count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      stores: stores.map((store) => ({ slug: store.slug, name: store.name, retailerName: retailersById.get(store.retailerId.toString())?.name ?? '' })),
      weeks: [...weeks]
        .sort()
        .map((week) => ({ week, ...isoWeekDates(week)! })),
    };
  }

  /** One flyer, if it is public in this city (expired ones only where historical access is permitted). */
  async getPublic(location: LocationContext, slug: string): Promise<FlyerDetailDto> {
    const filter = await this.publicFilter(location, ['current', 'upcoming', 'expired']);
    const record = await this.flyers.findOnePublic(filter, slug);
    if (!record) throw AppError.notFound('Flyer not found');
    const [dto] = await this.toPublicDtos([record], location, filter.now);
    if (!dto) throw AppError.notFound('Flyer not found');
    return toFlyerDetailDto(dto, record);
  }

  // ================================================================ helpers

  private async findOrThrow(id: string): Promise<FlyerRecord> {
    const flyer = await this.flyers.findById(id);
    if (!flyer) throw AppError.notFound('Flyer not found');
    return flyer;
  }

  private toInput(flyer: FlyerRecord): FlyerInput {
    return {
      retailerId: flyer.retailerId.toString(),
      scope: flyer.scope,
      storeId: flyer.storeId?.toString() ?? null,
      cityId: flyer.scope === 'city' ? (flyer.cityIds[0]?.toString() ?? null) : null,
      regionId: flyer.regionId?.toString() ?? null,
      title: flyer.title,
      flyerUrl: flyer.flyerUrl,
      documentUrl: flyer.documentUrl,
      startDate: flyer.startDate,
      expiryDate: flyer.expiryDate,
      sourceId: flyer.sourceId?.toString() ?? null,
      notes: flyer.notes,
    };
  }

  /** Validates a flyer and resolves where it applies. */
  private async prepare(input: FlyerInput, existing: FlyerRecord | null, now: Date): Promise<{ fields: PreparedFlyer; retailer: RetailerRecord }> {
    const retailer = await this.retailers.findById(input.retailerId);
    if (!retailer) throw AppError.invalidField('body.retailerId', 'Choose a retailer');
    if (retailer.archivedAt && !existing) throw AppError.invalidField('body.retailerId', 'This retailer is archived');
    const country = await this.countries.findById(retailer.countryId);
    if (!country) throw AppError.internal(new Error(`Country ${retailer.countryId.toString()} missing`));
    const area = await resolveOfferArea({ stores: this.stores, cities: this.cities, regions: this.regions }, retailer, country, input);

    // Dates as printed. An ended flyer can still be edited as long as its dates stay the same.
    const datesUnchanged = !!existing && existing.startDate === input.startDate && existing.expiryDate === input.expiryDate && existing.timezone === area.timezone;
    const validity = resolveValidity(input.startDate, input.expiryDate, area.timezone, now, { allowEnded: datesUnchanged });
    if (!validity.ok) {
      throw AppError.validation(validity.problems.map((problem) => ({ path: `body.${problem.field}`, message: problem.message })), validity.problems[0]!.message);
    }
    const startsAt = validity.validity.startsAt!;
    const expiresAt = validity.validity.expiresAt!;
    if ((expiresAt.getTime() - startsAt.getTime()) / 86_400_000 > MAX_FLYER_DAYS + 1) {
      throw AppError.invalidField('body.expiryDate', `A flyer runs for at most ${MAX_FLYER_DAYS} days`);
    }

    // The source decides whether pages may be stored and shown.
    let source: SourceRecord | null = null;
    if (input.sourceId) {
      source = await this.sources.findById(input.sourceId);
      if (!source || !source.retailerId.equals(retailer._id)) throw AppError.invalidField('body.sourceId', `Choose one of ${retailer.name}'s sources`);
    }
    if (existing && existing.pages.length > 0 && !viewerAllowed(source?.permission ?? null)) {
      throw AppError.invalidField(
        'body.sourceId',
        `This flyer has ${existing.pages.length} page image${existing.pages.length === 1 ? '' : 's'} that the chosen source does not permit showing. Remove the pages first.`,
      );
    }

    return {
      retailer,
      fields: {
        retailerId: retailer._id,
        scope: input.scope,
        storeId: area.storeId,
        countryId: retailer.countryId,
        countryCode: retailer.countryCode,
        regionId: area.regionId,
        cityIds: area.cities.map((city) => city._id),
        timezone: area.timezone,
        title: input.title,
        flyerUrl: input.flyerUrl,
        documentUrl: input.documentUrl ?? null,
        startDate: input.startDate,
        expiryDate: input.expiryDate,
        startsAt,
        expiresAt,
        currencyCode: retailer.currencyCode,
        sourceId: source?._id ?? null,
        notes: input.notes ?? null,
      },
    };
  }

  /** "freshco-weekly-flyer-2026-11-20", with "-2", "-3"... when taken. */
  private async createWithUniqueSlug(retailer: RetailerRecord, attrs: Omit<FlyerAttrs, 'slug' | 'createdAt' | 'updatedAt'>): Promise<FlyerRecord> {
    const title = slugify(attrs.title).replace(new RegExp(`^${retailer.slug}-?`), '');
    const base = [retailer.slug, title, attrs.startDate].filter(Boolean).join('-').slice(0, 150).replace(/-+$/, '');
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const slug = attempt === 1 ? base : `${base}-${attempt}`;
      if (await this.flyers.slugExists(slug)) continue;
      try {
        return await this.flyers.create({ ...attrs, slug });
      } catch (error) {
        if (isDuplicateKeyError(error) && (error as { keyPattern?: Record<string, unknown> }).keyPattern?.slug) continue;
        throw error;
      }
    }
    return this.flyers.create({ ...attrs, slug: `${base}-${new Types.ObjectId().toString().slice(-8)}` });
  }

  private async assertPublishable(flyer: FlyerRecord): Promise<void> {
    const [retailer, store] = await Promise.all([this.retailers.findById(flyer.retailerId), flyer.storeId ? this.stores.findById(flyer.storeId) : Promise.resolve(null)]);
    if (!retailer || retailer.archivedAt) throw AppError.conflict('The retailer of this flyer is archived.');
    if (flyer.storeId && (!store || store.archivedAt)) throw AppError.conflict('The store of this flyer is archived.');
  }

  private async publicFilter(location: LocationContext, timings: FlyerTiming[]): Promise<FlyerPublicFilter> {
    const countryId = toObjectId(location.country.id);
    const cityId = toObjectId(location.city.id);
    const [hiddenRetailerIds, hiddenStoreIds, archiveSourceIds] = await Promise.all([
      this.retailers.findHiddenIdsByCountry(countryId),
      this.stores.findHiddenIdsInCity(cityId),
      timings.includes('expired') ? this.sources.findIdsAllowingFlyerHistory(countryId) : Promise.resolve([]),
    ]);
    return { cityId, now: this.clock(), hiddenRetailerIds, hiddenStoreIds, timings, archiveSourceIds };
  }

  private async applyPublicFilters(filter: FlyerPublicFilter, location: LocationContext, query: PublicFlyerQuery): Promise<void> {
    if (query.retailer) {
      const retailer = await this.retailers.findByCountryAndSlug(toObjectId(location.country.id), query.retailer);
      if (!retailer || filter.hiddenRetailerIds.some((id) => id.equals(retailer._id))) throw AppError.notFound('Retailer not found');
      filter.retailerId = retailer._id;
    }
    if (query.store) {
      const visibleRetailers = await this.retailers.findVisibleByCountry(toObjectId(location.country.id));
      const store = await this.stores.findVisibleBySlug(filter.cityId, query.store, visibleRetailers.map((retailer) => retailer._id));
      if (!store) throw AppError.notFound('Store not found');
      filter.store = { id: store._id, retailerId: store.retailerId };
    }
    if (query.week) {
      const week = isoWeekDates(query.week);
      if (!week) throw AppError.invalidField('query.week', 'This week does not exist');
      filter.overlaps = {
        from: startOfZonedDay(week.first, location.city.timezone),
        to: startOfZonedDay(addDaysToIsoDate(week.last, 1), location.city.timezone),
      };
    }
  }

  private async toPublicDtos(records: FlyerRecord[], location: LocationContext, now: Date): Promise<FlyerDto[]> {
    if (records.length === 0) return [];
    const [retailers, stores, sources] = await Promise.all([
      this.retailers.findByIds(records.map((record) => record.retailerId)),
      this.stores.findByIds(records.map((record) => record.storeId).filter((id): id is Types.ObjectId => !!id)),
      this.sources.findByIds(records.map((record) => record.sourceId).filter((id): id is Types.ObjectId => !!id)),
    ]);
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    const storesById = new Map(stores.map((store) => [store._id.toString(), store]));
    const sourcesById = new Map(sources.map((source) => [source._id.toString(), source]));
    const dtos: FlyerDto[] = [];
    for (const record of records) {
      const retailer = retailersById.get(record.retailerId.toString());
      if (!retailer) continue;
      const store: StoreRecord | null = record.storeId ? (storesById.get(record.storeId.toString()) ?? null) : null;
      if (record.storeId && !store) continue;
      const source = record.sourceId ? (sourcesById.get(record.sourceId.toString()) ?? null) : null;
      dtos.push(toFlyerDto(record, flyerTiming(record, now), retailer, store, source, location));
    }
    return dtos;
  }

  private async toAdminDtos(records: FlyerRecord[]): Promise<AdminFlyerDto[]> {
    if (records.length === 0) return [];
    const now = this.clock();
    const unique = (ids: (Types.ObjectId | null)[]) => [...new Map(ids.filter((id): id is Types.ObjectId => !!id).map((id) => [id.toString(), id])).values()];
    const [retailers, stores, cities, regions, sources, users, dealCounts, tree] = await Promise.all([
      this.retailers.findByIds(unique(records.map((record) => record.retailerId))),
      this.stores.findByIds(unique(records.map((record) => record.storeId))),
      this.cities.findByIds(unique(records.flatMap((record) => record.cityIds))),
      this.regions.findByIds(unique(records.map((record) => record.regionId))),
      this.sources.findByIds(unique(records.map((record) => record.sourceId))),
      this.users.findByIds(unique(records.flatMap((record) => [record.verifiedBy, ...record.statusHistory.map((change) => change.by)]))),
      this.deals.countByFlyerIds(records.map((record) => record._id)),
      this.locations.getTree().catch(() => []),
    ]);
    const index = <T extends { _id: Types.ObjectId }>(items: T[]) => new Map(items.map((item) => [item._id.toString(), item]));
    const retailersById = index(retailers);
    const storesById = index(stores);
    const citiesById = index(cities);
    const regionsById = index(regions);
    const sourcesById = index(sources);
    const usersById = index(users);
    const launched = new Map<string, { country: { slug: string }; region: { slug: string }; city: { slug: string } }>();
    for (const country of tree) {
      for (const region of country.regions) {
        for (const city of region.cities) launched.set(city.id, { country, region, city });
      }
    }
    const userRef = (id: Types.ObjectId | null) => {
      const user = id ? usersById.get(id.toString()) : undefined;
      return user ? { id: user._id.toString(), name: user.name } : null;
    };

    return records.map((record): AdminFlyerDto => {
      const retailer = retailersById.get(record.retailerId.toString());
      const store = record.storeId ? storesById.get(record.storeId.toString()) : undefined;
      const region = record.regionId ? regionsById.get(record.regionId.toString()) : undefined;
      const source = record.sourceId ? (sourcesById.get(record.sourceId.toString()) ?? null) : null;
      const timing = flyerTiming(record, now);
      const allowed = viewerAllowed(source?.permission ?? null);
      const history = historicalAccessAllowed(source?.permission ?? null);
      const launchedCity = record.cityIds.map((id) => launched.get(id.toString())).find(Boolean);

      const reasons: string[] = [];
      if (record.status !== 'published') reasons.push(record.status === 'draft' ? 'Not published yet' : 'Withdrawn');
      if (timing === 'expired' && !history) reasons.push('The flyer has ended (its source does not permit showing past flyers)');
      if (!retailer || !retailer.enabled || retailer.archivedAt) reasons.push('The retailer is hidden');
      if (record.storeId && (!store || !store.enabled || store.archivedAt)) reasons.push('The store is hidden');
      if (!launchedCity) reasons.push('Not in a launched city yet');

      return {
        id: record._id.toString(),
        slug: record.slug,
        title: record.title,
        status: record.status,
        timing,
        availableActions: FLYER_ACTIONS.filter((action) => canApplyFlyerAction(action, record.status)),
        retailer: {
          id: record.retailerId.toString(),
          name: retailer?.name ?? 'Unknown retailer',
          countryCode: record.countryCode,
          enabled: retailer?.enabled ?? false,
          archived: !!retailer?.archivedAt,
        },
        scope: record.scope,
        store: record.storeId ? { id: record.storeId.toString(), name: store?.name ?? 'Unknown store', enabled: store?.enabled ?? false, archived: !!store?.archivedAt } : null,
        region: region ? { id: region._id.toString(), name: region.name } : null,
        cities: record.cityIds.map((id) => ({ id: id.toString(), name: citiesById.get(id.toString())?.name ?? 'Unknown city' })),
        timezone: record.timezone,
        flyerUrl: record.flyerUrl,
        documentUrl: record.documentUrl,
        startDate: record.startDate,
        expiryDate: record.expiryDate,
        startsAt: record.startsAt.toISOString(),
        expiresAt: record.expiresAt.toISOString(),
        currencyCode: record.currencyCode,
        source: sourcePermissionSummary(source),
        externalId: record.externalId,
        syncRunId: record.syncRunId?.toString() ?? null,
        pages: record.pages.map((page, position) => ({ ...toFlyerPageDto(page, position), bytes: page.bytes, uploadedAt: page.uploadedAt.toISOString() })),
        viewerAllowed: allowed,
        viewerProblems: allowed ? [] : viewerProblems(source?.name ?? null, source?.permission ?? null),
        historicalAccess: history,
        dealCounts: dealCounts.get(record._id.toString()) ?? {},
        statusHistory: record.statusHistory.map((change) => ({ status: change.status, at: change.at.toISOString(), by: userRef(change.by), note: change.note })),
        publishedAt: record.publishedAt?.toISOString() ?? null,
        lastVerifiedAt: record.lastVerifiedAt?.toISOString() ?? null,
        verifiedBy: userRef(record.verifiedBy),
        notes: record.notes,
        publiclyVisible: reasons.length === 0,
        hiddenReasons: reasons,
        publicPath: launchedCity ? flyerPagePath(launchedCity, record.slug) : null,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
      };
    });
  }
}

export const flyerService = new FlyerService();
