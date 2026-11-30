/**
 * Data-source rules (spec 7–8, docs/DATA_COLLECTION.md §1). A source is a place DealsHub may take
 * offers from; it can be collected only while its permission record is approved and allows both
 * automated collection and redistribution. Pure functions, unit-tested.
 */

export const COLLECTION_METHODS = ['official_api', 'authorized_feed', 'partner_feed', 'permitted_scraping', 'manual'] as const;
export type CollectionMethod = (typeof COLLECTION_METHODS)[number];

export const COLLECTION_METHOD_LABELS: Record<CollectionMethod, string> = {
  official_api: 'Official retailer API',
  authorized_feed: 'Authorised data feed',
  partner_feed: 'Partner feed',
  permitted_scraping: 'Website collection with written permission',
  manual: 'Copied by staff (no collector)',
};

export const PERMISSION_STATUSES = ['pending', 'approved', 'denied', 'revoked'] as const;
export type PermissionStatus = (typeof PERMISSION_STATUSES)[number];

/**
 * Collector adapters that exist in the Python collectors (`scrapers/sources`). A source can run
 * only with one of these. Retailer-specific adapters are written only after that retailer's
 * permission is approved; none exists today.
 */
export const ADAPTERS = {
  dealshub_feed_v1: {
    label: 'DealsHub feed format, version 1 (JSON offers supplied by the source)',
    methods: ['official_api', 'authorized_feed', 'partner_feed'] as CollectionMethod[],
    needsEndpoint: true,
  },
} as const;
export type AdapterKey = keyof typeof ADAPTERS;
export const ADAPTER_KEYS = Object.keys(ADAPTERS) as AdapterKey[];

export function isAdapterKey(value: string | null | undefined): value is AdapterKey {
  return !!value && Object.hasOwn(ADAPTERS, value);
}

/** Offers from these methods may be published without a person's review once the source allows it. */
export const TRUSTED_FEED_METHODS: readonly CollectionMethod[] = ['official_api', 'authorized_feed', 'partner_feed'];

export const DEFAULT_REQUESTS_PER_MINUTE = 6;
export const MAX_REQUESTS_PER_MINUTE = 120;
export const DEFAULT_STALE_AFTER_HOURS = 48;

export interface SourcePermissionState {
  status: PermissionStatus;
  automatedCollectionAllowed: boolean;
  redistributionAllowed: boolean;
  robotsTxtReviewedAt: Date | null;
  accessRestrictions: boolean;
}

export interface EnableCheckInput {
  collectionMethod: CollectionMethod;
  adapterKey: string | null;
  endpointUrl: string | null;
  permission: SourcePermissionState;
  retailerArchived: boolean;
}

/** Why a source cannot be enabled (empty = it can). Shown to admins as they are. */
export function enableProblems(source: EnableCheckInput): string[] {
  const problems: string[] = [];
  const permission = source.permission;
  if (permission.status !== 'approved') problems.push('The permission record is not approved');
  if (!permission.automatedCollectionAllowed) problems.push('The permission does not allow automated collection');
  if (!permission.redistributionAllowed) problems.push('The permission does not allow publishing the data');
  if (source.collectionMethod === 'manual') problems.push('Offers from this source are copied by staff; there is nothing to run');
  if (source.collectionMethod === 'permitted_scraping') {
    if (!permission.robotsTxtReviewedAt) problems.push('robots.txt has not been reviewed');
    if (permission.accessRestrictions) problems.push('The website restricts access (login, paywall, CAPTCHA or anti-bot measures): it cannot be collected');
  }
  if (source.collectionMethod !== 'manual') {
    if (!isAdapterKey(source.adapterKey)) problems.push('No collector exists for this source yet');
    else {
      const adapter = ADAPTERS[source.adapterKey];
      if (!adapter.methods.includes(source.collectionMethod)) problems.push('The chosen collector does not support this collection method');
      if (adapter.needsEndpoint && !source.endpointUrl) problems.push('The collector needs the address of the feed or API');
    }
  }
  if (source.retailerArchived) problems.push('The retailer is archived');
  return problems;
}

const CRON_FIELDS: { name: string; min: number; max: number }[] = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of week', min: 0, max: 7 },
];

function validCronPart(part: string, min: number, max: number): boolean {
  const [range = '', step, ...rest] = part.split('/');
  if (rest.length > 0) return false;
  if (step !== undefined && !(/^\d+$/.test(step) && Number(step) >= 1 && Number(step) <= max)) return false;
  if (range === '*') return true;
  const bounds = range.split('-');
  if (bounds.length > 2 || bounds.some((bound) => !/^\d+$/.test(bound))) return false;
  const numbers = bounds.map(Number);
  if (numbers.some((value) => value < min || value > max)) return false;
  return numbers.length === 1 || numbers[0]! <= numbers[1]!;
}

/** Validates a standard 5-field cron pattern ("0 6 * * *"); returns a problem or null. */
export function cronProblem(pattern: string): string | null {
  const fields = pattern.trim().split(/\s+/);
  if (fields.length !== 5) return 'Use 5 fields: minute, hour, day of month, month, day of week (e.g. "0 6 * * *")';
  for (const [index, field] of fields.entries()) {
    const spec = CRON_FIELDS[index]!;
    if (!field.split(',').every((part) => validCronPart(part, spec.min, spec.max))) return `The ${spec.name} field "${field}" is not valid`;
  }
  // Running more often than every 15 minutes is never needed for weekly offers and burdens sources.
  const minute = fields[0]!;
  if (minute === '*' || /^\*\/(\d+)$/.test(minute) && Number(minute.slice(2)) < 15) return 'Collect at most every 15 minutes';
  return null;
}
