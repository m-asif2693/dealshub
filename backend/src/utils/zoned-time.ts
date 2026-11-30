/**
 * Calendar dates in a given IANA time zone, converted to and from UTC instants without a date
 * library (Intl only). Deals are entered as calendar dates ("valid Nov 25 to Dec 1") in the
 * store's or city's time zone and stored as UTC instants.
 */

export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let existing = formatters.get(timeZone);
  if (!existing) {
    existing = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, existing);
  }
  return existing;
}

/** Wall-clock parts of an instant in a time zone. */
function zonedParts(instant: Date, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(instant).map((part) => [part.type, part.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Offset of the zone from UTC at an instant, in milliseconds (Toronto in winter: -5 h). */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** True when "2026-02-30" is not a real date. */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** The instant when a calendar date starts (00:00) in a time zone. Handles DST changes. */
export function startOfZonedDay(isoDate: string, timeZone: string): Date {
  if (!isValidIsoDate(isoDate)) throw new Error(`Invalid date "${isoDate}"`);
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  const wallClock = Date.UTC(year, month - 1, day);
  // Two passes settle the offset even when the day starts next to a DST transition.
  let guess = wallClock - zoneOffsetMs(new Date(wallClock), timeZone);
  guess = wallClock - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

/** "2026-11-25" + n days, as a calendar date. */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** The end of a calendar date (exclusive): the start of the next day in that time zone. */
export function endOfZonedDay(isoDate: string, timeZone: string): Date {
  return startOfZonedDay(addDaysToIsoDate(isoDate, 1), timeZone);
}

/** The calendar date of an instant in a time zone ("2026-11-25"). */
export function zonedIsoDate(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
