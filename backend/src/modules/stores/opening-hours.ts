/**
 * Store opening hours: a list of periods, each on one day of the week, in the store's local time.
 * A period that closes at or before it opens runs past midnight (e.g. 07:00-01:00); "24:00" means
 * midnight at the end of the day, so 00:00-24:00 is open all day.
 */
export const DAYS_OF_WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export interface OpeningPeriod {
  day: DayOfWeek;
  opens: string;
  closes: string;
}

export const MAX_PERIODS_PER_DAY = 3;
export const OPENS_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const CLOSES_PATTERN = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

const MINUTES_PER_DAY = 24 * 60;

function toMinutes(time: string): number {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
}

/** [start, end) in minutes from the start of the period's day; overnight periods end after 1440. */
function toRange(period: OpeningPeriod): [number, number] {
  const opens = toMinutes(period.opens);
  const closes = toMinutes(period.closes);
  const end = closes === MINUTES_PER_DAY ? closes : closes <= opens ? closes + MINUTES_PER_DAY : closes;
  return [opens, end];
}

/** Sorted by weekday, then opening time, for stable storage and comparison. */
export function sortPeriods(periods: readonly OpeningPeriod[]): OpeningPeriod[] {
  return [...periods].sort(
    (a, b) => DAYS_OF_WEEK.indexOf(a.day) - DAYS_OF_WEEK.indexOf(b.day) || toMinutes(a.opens) - toMinutes(b.opens),
  );
}

/** Returns problems with a set of periods (empty when valid). Assumes each time matches its pattern. */
export function findOpeningHoursProblems(periods: readonly OpeningPeriod[]): string[] {
  const problems: string[] = [];
  for (const day of DAYS_OF_WEEK) {
    const dayPeriods = sortPeriods(periods.filter((period) => period.day === day));
    if (dayPeriods.length > MAX_PERIODS_PER_DAY) {
      problems.push(`${capitalize(day)} has more than ${MAX_PERIODS_PER_DAY} opening periods`);
      continue;
    }
    let previousEnd = -1;
    for (const period of dayPeriods) {
      if (period.opens === period.closes) {
        problems.push(`${capitalize(day)}: opening and closing times must differ`);
        continue;
      }
      const [start, end] = toRange(period);
      if (start < previousEnd) problems.push(`${capitalize(day)}: opening periods overlap`);
      previousEnd = Math.max(previousEnd, end);
    }
  }
  return problems;
}

export function periodsEqual(a: readonly OpeningPeriod[], b: readonly OpeningPeriod[]): boolean {
  const left = sortPeriods(a);
  const right = sortPeriods(b);
  return (
    left.length === right.length &&
    left.every((period, index) => {
      const other = right[index];
      return other !== undefined && period.day === other.day && period.opens === other.opens && period.closes === other.closes;
    })
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
