import { evaluateTracking } from '../../src/modules/price-tracking/price-tracking-rules';

const state = (overrides: Partial<Parameters<typeof evaluateTracking>[0]> = {}) => ({
  targetPriceMinor: null,
  lastSeenPriceMinor: null,
  lastAlertPriceMinor: null,
  ...overrides,
});

describe('price alerts', () => {
  it('alerts once when the price reaches the target, and again only for a lower price', () => {
    const first = evaluateTracking(state({ targetPriceMinor: 350, lastSeenPriceMinor: 399 }), 349);
    expect(first).toEqual({ alert: 'target_reached', previousPriceMinor: 399, next: { lastSeenPriceMinor: 349, lastAlertPriceMinor: 349 } });
    expect(evaluateTracking({ targetPriceMinor: 350, ...first.next }, 349).alert).toBeNull();
    expect(evaluateTracking({ targetPriceMinor: 350, ...first.next }, 329).alert).toBe('target_reached');
  });

  it('alerts again after the price rose above the target and came back', () => {
    const above = evaluateTracking(state({ targetPriceMinor: 350, lastSeenPriceMinor: 349, lastAlertPriceMinor: 349 }), 399);
    expect(above.alert).toBeNull();
    expect(above.next.lastAlertPriceMinor).toBeNull();
    expect(evaluateTracking({ targetPriceMinor: 350, ...above.next }, 349).alert).toBe('target_reached');
  });

  it('without a target, alerts when the price drops below the previous verified price', () => {
    expect(evaluateTracking(state(), 399).alert).toBeNull();
    expect(evaluateTracking(state({ lastSeenPriceMinor: 399 }), 399).alert).toBeNull();
    expect(evaluateTracking(state({ lastSeenPriceMinor: 399 }), 349)).toMatchObject({ alert: 'price_drop', previousPriceMinor: 399 });
    expect(evaluateTracking(state({ lastSeenPriceMinor: 349, lastAlertPriceMinor: 349 }), 399).next.lastAlertPriceMinor).toBeNull();
  });

  it('keeps the previous price when there is no verified price (a gap is not a drop)', () => {
    const gap = evaluateTracking(state({ lastSeenPriceMinor: 399 }), null);
    expect(gap).toEqual({ alert: null, previousPriceMinor: 399, next: { lastSeenPriceMinor: 399, lastAlertPriceMinor: null } });
    expect(evaluateTracking({ targetPriceMinor: null, ...gap.next }, 349).alert).toBe('price_drop');
  });
});
