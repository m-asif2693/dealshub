import { logger } from '../../config/logger';
import { priceTrackingService } from '../../modules/price-tracking/price-tracking.service';

export const EVALUATE_PRICE_TRACKINGS_JOB_NAME = 'evaluate-price-trackings';
/** Deals change when staff approve or verify them and when collectors run; a quarter hour is timely. */
export const EVALUATE_PRICE_TRACKINGS_EVERY_MS = 15 * 60_000;

/** Records price alerts for trackings whose best verified price met them (spec 15.3). Idempotent. */
export async function processEvaluatePriceTrackings(): Promise<{ evaluated: number; alerts: number }> {
  const result = await priceTrackingService.evaluateAll();
  if (result.alerts > 0) logger.info(result, 'Price alerts recorded');
  return result;
}
