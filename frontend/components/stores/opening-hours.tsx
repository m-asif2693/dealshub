import { formatClockTime, formatDate } from "@/lib/format";
import { DAY_LABELS, DAYS_OF_WEEK, type OpeningPeriod } from "@/types/store";

function describe(periods: OpeningPeriod[]): string {
  if (periods.length === 0) return "Closed";
  return periods
    .map((period) =>
      period.opens === "00:00" && period.closes === "24:00"
        ? "Open 24 hours"
        : `${formatClockTime(period.opens)} – ${formatClockTime(period.closes)}`,
    )
    .join(", ");
}

/** Verified opening hours, one row per day; days without periods are closed. */
export function OpeningHoursTable({ hours, timezone }: { hours: { periods: OpeningPeriod[]; verifiedAt: string }; timezone: string }) {
  return (
    <div className="grid gap-3">
      <table className="w-full text-sm">
        <caption className="sr-only">Opening hours</caption>
        <tbody className="divide-y">
          {DAYS_OF_WEEK.map((day) => (
            <tr key={day}>
              <th scope="row" className="py-2 pr-4 text-left font-medium">
                {DAY_LABELS[day]}
              </th>
              <td className="py-2 text-right tabular-nums">{describe(hours.periods.filter((period) => period.day === day))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">Hours verified on {formatDate(hours.verifiedAt, timezone)}. Holiday hours may differ.</p>
    </div>
  );
}
