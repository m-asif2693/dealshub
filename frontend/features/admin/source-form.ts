/** Choices shared by the source form and its Server Actions. */

/** Schedule presets (5-field cron, evaluated in the chosen time zone). */
export const SCHEDULE_PRESETS: Record<string, { label: string; cron: string }> = {
  daily_6: { label: "Every day at 6:00", cron: "0 6 * * *" },
  every_12h: { label: "Every 12 hours", cron: "0 */12 * * *" },
  every_6h: { label: "Every 6 hours", cron: "0 */6 * * *" },
  weekly_mon_6: { label: "Mondays at 6:00", cron: "0 6 * * 1" },
};

/** The preset matching a stored cron pattern ("custom" when none does, "" when there is no schedule). */
export function presetOf(cron: string | null | undefined): string {
  if (!cron) return "";
  return Object.entries(SCHEDULE_PRESETS).find(([, preset]) => preset.cron === cron)?.[0] ?? "custom";
}

/** Time zones of Canada and the United States, for collection schedules. */
export const SCHEDULE_TIME_ZONES = [
  "America/St_Johns",
  "America/Halifax",
  "America/Toronto",
  "America/Winnipeg",
  "America/Regina",
  "America/Edmonton",
  "America/Vancouver",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
] as const;
