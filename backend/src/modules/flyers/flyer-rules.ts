/**
 * Weekly flyer rules (spec 11, docs/DATA_COLLECTION.md §7). Pure functions, unit-tested.
 *
 * A flyer's metadata and the link to the original are always shown. Its pages (images) may be
 * stored and shown only when its source's permission record, approved by a super admin, allows
 * redistribution; expired flyers stay listed only where that permission also allows historical access.
 */

/** draft: being prepared (not public) -> published -> withdrawn (removed from the website). */
export const FLYER_STATUSES = ['draft', 'published', 'withdrawn'] as const;
export type FlyerStatus = (typeof FLYER_STATUSES)[number];

/** Derived from the printed dates, never stored. */
export const FLYER_TIMINGS = ['upcoming', 'current', 'expired'] as const;
export type FlyerTiming = (typeof FLYER_TIMINGS)[number];

export const FLYER_ACTIONS = ['publish', 'withdraw', 'verify'] as const;
export type FlyerAction = (typeof FLYER_ACTIONS)[number];

/** Weekly and bi-weekly flyers; monthly catalogues at most. */
export const MAX_FLYER_DAYS = 45;
export const MAX_FLYER_PAGES = 40;

export function flyerTiming(validity: { startsAt: Date; expiresAt: Date }, now: Date): FlyerTiming {
  if (validity.expiresAt <= now) return 'expired';
  if (validity.startsAt > now) return 'upcoming';
  return 'current';
}

export function canApplyFlyerAction(action: FlyerAction, status: FlyerStatus): boolean {
  switch (action) {
    case 'publish':
      return status === 'draft' || status === 'withdrawn';
    case 'withdraw':
      return status === 'published';
    case 'verify':
      return status === 'published';
  }
}

/** The parts of a source's permission record that decide what may be shown of its flyers. */
export interface FlyerSourcePermission {
  status: 'pending' | 'approved' | 'denied' | 'revoked';
  redistributionAllowed: boolean;
  historicalAccessAllowed?: boolean | undefined;
}

/** Pages may be stored and shown: the flyer's source has an approved permission that allows redistribution. */
export function viewerAllowed(permission: FlyerSourcePermission | null): boolean {
  return !!permission && permission.status === 'approved' && permission.redistributionAllowed;
}

/** An expired flyer may stay listed (with its viewer, if allowed). */
export function historicalAccessAllowed(permission: FlyerSourcePermission | null): boolean {
  return viewerAllowed(permission) && !!permission?.historicalAccessAllowed;
}

/** Why a flyer's pages cannot be shown (shown to staff as they are); empty when they can. */
export function viewerProblems(sourceName: string | null, permission: FlyerSourcePermission | null): string[] {
  if (!permission) return ['The flyer has no source with a permission record: only its details and the link to the original are shown'];
  const problems: string[] = [];
  if (permission.status !== 'approved') problems.push(`The permission of ${sourceName ?? 'its source'} is ${permission.status}, not approved`);
  if (!permission.redistributionAllowed) problems.push(`The permission of ${sourceName ?? 'its source'} does not allow republishing its content`);
  return problems;
}

const ISO_WEEK = /^(\d{4})-W(\d{2})$/;

/**
 * The Monday-to-Sunday calendar dates of an ISO week ("2026-W48" -> 2026-11-23 .. 2026-11-29), or
 * null when the week does not exist.
 */
export function isoWeekDates(week: string): { first: string; last: string } | null {
  const match = ISO_WEEK.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  if (number < 1 || number > isoWeeksInYear(year)) return null;
  // The week containing January 4th is week 1.
  const jan4 = Date.UTC(year, 0, 4);
  const jan4Weekday = (new Date(jan4).getUTCDay() + 6) % 7; // Monday = 0
  const monday = jan4 - jan4Weekday * 86_400_000 + (number - 1) * 7 * 86_400_000;
  return { first: new Date(monday).toISOString().slice(0, 10), last: new Date(monday + 6 * 86_400_000).toISOString().slice(0, 10) };
}

function isoWeeksInYear(year: number): number {
  // A year has 53 weeks when it starts on a Thursday, or on a Wednesday in a leap year.
  const weekday = new Date(Date.UTC(year, 0, 1)).getUTCDay();
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return weekday === 4 || (leap && weekday === 3) ? 53 : 52;
}

/** The ISO week ("2026-W48") a calendar date ("2026-11-26") belongs to. */
export function isoWeekOf(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  const date = Date.UTC(year, month - 1, day);
  const weekday = (new Date(date).getUTCDay() + 6) % 7;
  // The Thursday of the same week decides the year.
  const thursday = new Date(date + (3 - weekday) * 86_400_000);
  const weekYear = thursday.getUTCFullYear();
  const firstThursday = Date.UTC(weekYear, 0, 4) + (3 - ((new Date(Date.UTC(weekYear, 0, 4)).getUTCDay() + 6) % 7)) * 86_400_000;
  const number = 1 + Math.round((thursday.getTime() - firstThursday) / (7 * 86_400_000));
  return `${weekYear}-W${String(number).padStart(2, '0')}`;
}
