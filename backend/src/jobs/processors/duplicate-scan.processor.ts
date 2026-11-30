import { type DuplicateScanReport, matchReviewService } from '../../modules/match-reviews/match-review.service';

export const DUPLICATE_SCAN_JOB_NAME = 'duplicate-scan';
export const DUPLICATE_SCAN_SCHEDULER_ID = 'duplicate-scan-nightly';
/** Every night at 03:30 Toronto time, outside shopping and editing hours. */
export const DUPLICATE_SCAN_SCHEDULE = { pattern: '30 3 * * *', tz: 'America/Toronto' } as const;

/**
 * Checks the whole catalogue for probable duplicate products and raises a review for each new
 * pair (spec 5.3). Idempotent: pairs already reviewed, pending or decided are skipped.
 */
export async function processDuplicateScan(): Promise<DuplicateScanReport> {
  return matchReviewService.runDuplicateScan();
}
