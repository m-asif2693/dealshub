/** Display formatting shared by admin and public pages. */

/** Admin screens show times in the launch market's zone until per-user preferences exist. */
export const ADMIN_TIME_ZONE = "America/Toronto";

/** "Nov 25, 2026, 10:30 a.m. EST". (Intl forbids timeZoneName together with dateStyle/timeStyle.) */
export function formatDateTime(iso: string, timeZone = ADMIN_TIME_ZONE, locale = "en-CA"): string {
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  }).format(new Date(iso));
}

export function formatDate(iso: string, timeZone = ADMIN_TIME_ZONE, locale = "en-CA"): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone }).format(new Date(iso));
}

/** "08:00" -> "8:00 a.m.", "24:00" -> "midnight" (store-local wall-clock times, no zone math). */
export function formatClockTime(time: string, locale = "en-CA"): string {
  if (time === "24:00" || time === "00:00") return "midnight";
  const [hours = "0", minutes = "0"] = time.split(":");
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, 0, 1, Number(hours), Number(minutes))),
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** "$3.99" from minor units (the currency code is shown separately where countries could mix). */
export function formatMoney(amountMinor: number, currencyCode: string, locale = "en-CA"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: currencyCode, currencyDisplay: "narrowSymbol" }).format(amountMinor / 100);
}

/** "$0.20 / 100 mL", "$0.299 / 100 g" (up to 3 decimals, as on shelf labels). */
export function formatUnitPrice(unitPrice: { amount: string; per: string }, currencyCode: string, locale = "en-CA"): string {
  const amount = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currencyCode,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  }).format(Number(unitPrice.amount));
  return `${amount} / ${unitPrice.per}`;
}

/** "27% off": rounded DOWN so a discount is never overstated. */
export function formatDiscount(percentage: number): string {
  return `${Math.floor(percentage)}% off`;
}

/** A calendar date as entered for a store ("2026-12-01" -> "Dec 1"); no time-zone shift. */
export function formatCalendarDate(isoDate: string, locale = "en-CA", withYear = false): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/** "Nov 20 – Nov 26" for two calendar dates as printed (the year is added when they differ). */
export function formatDateRange(first: string, last: string, locale = "en-CA"): string {
  const withYear = first.slice(0, 4) !== last.slice(0, 4);
  return `${formatCalendarDate(first, locale, withYear)} – ${formatCalendarDate(last, locale, withYear)}`;
}

/** "Nov 25" for an instant, in a place's time zone. */
export function formatShortDate(iso: string, timeZone: string, locale = "en-CA"): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone }).format(new Date(iso));
}
