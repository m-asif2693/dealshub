import { logger } from '../../config/logger';
import { dealService } from '../../modules/deals/deal.service';

export const EXPIRE_DEALS_JOB_NAME = 'expire-deals';
export const MARK_STALE_DEALS_JOB_NAME = 'mark-stale-deals';
/** Expiry runs often: listings also hide ended offers by their dates, so this only updates statuses. */
export const EXPIRE_DEALS_EVERY_MS = 5 * 60_000;
export const MARK_STALE_DEALS_EVERY_MS = 60 * 60_000;

/** Deals whose verified expiry has passed become expired (spec 6.5 step 10). Idempotent. */
export async function processExpireDeals(): Promise<{ expired: number }> {
  const expired = await dealService.expireEnded();
  if (expired > 0) logger.info({ expired }, 'Expired deals whose offer period ended');
  return { expired };
}

/** Live deals not re-verified within DEAL_STALE_AFTER_DAYS become stale (spec 27 "stale deal checking"). Idempotent. */
export async function processMarkStaleDeals(): Promise<{ stale: number }> {
  const stale = await dealService.markStale();
  if (stale > 0) logger.info({ stale }, 'Marked deals stale');
  return { stale };
}
