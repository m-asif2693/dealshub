import type { PriceAlertReason } from './price-tracking.model';

/**
 * When a tracked product's best verified price makes an alert (spec 15.3). Pure function.
 *
 * - With a target: alert when the price is at or below the target, once per price level (a lower
 *   price alerts again; rising above the target resets it).
 * - Without a target: alert when the price drops below the previous verified best price (rising
 *   above the last alerted price resets it).
 * - No verified price: nothing happens, and the previous price is kept (gaps are not drops).
 */
export interface TrackingState {
  targetPriceMinor: number | null;
  lastSeenPriceMinor: number | null;
  lastAlertPriceMinor: number | null;
}

export interface TrackingDecision {
  alert: PriceAlertReason | null;
  previousPriceMinor: number | null;
  next: Pick<TrackingState, 'lastSeenPriceMinor' | 'lastAlertPriceMinor'>;
}

export function evaluateTracking(state: TrackingState, bestPriceMinor: number | null): TrackingDecision {
  const previous = state.lastSeenPriceMinor;
  if (bestPriceMinor === null) {
    return { alert: null, previousPriceMinor: previous, next: { lastSeenPriceMinor: previous, lastAlertPriceMinor: state.lastAlertPriceMinor } };
  }
  let lastAlert = state.lastAlertPriceMinor;
  // The price went back up: a later drop is news again.
  if (lastAlert !== null && bestPriceMinor > lastAlert) lastAlert = null;
  if (state.targetPriceMinor !== null && bestPriceMinor > state.targetPriceMinor) lastAlert = null;

  let alert: PriceAlertReason | null = null;
  const belowLastAlert = lastAlert === null || bestPriceMinor < lastAlert;
  if (state.targetPriceMinor !== null) {
    if (bestPriceMinor <= state.targetPriceMinor && belowLastAlert) alert = 'target_reached';
  } else if (previous !== null && bestPriceMinor < previous && belowLastAlert) {
    alert = 'price_drop';
  }
  return {
    alert,
    previousPriceMinor: previous,
    next: { lastSeenPriceMinor: bestPriceMinor, lastAlertPriceMinor: alert ? bestPriceMinor : lastAlert },
  };
}
