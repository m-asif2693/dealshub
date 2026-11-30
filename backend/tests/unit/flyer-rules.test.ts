import {
  canApplyFlyerAction,
  flyerTiming,
  historicalAccessAllowed,
  isoWeekDates,
  isoWeekOf,
  viewerAllowed,
  viewerProblems,
} from '../../src/modules/flyers/flyer-rules';

describe('flyer timing', () => {
  const validity = { startsAt: new Date('2026-11-20T05:00:00Z'), expiresAt: new Date('2026-11-27T05:00:00Z') };

  it('is upcoming before the first day, current until the end, expired after', () => {
    expect(flyerTiming(validity, new Date('2026-11-20T04:59:59Z'))).toBe('upcoming');
    expect(flyerTiming(validity, new Date('2026-11-20T05:00:00Z'))).toBe('current');
    expect(flyerTiming(validity, new Date('2026-11-27T04:59:59Z'))).toBe('current');
    expect(flyerTiming(validity, new Date('2026-11-27T05:00:00Z'))).toBe('expired');
  });
});

describe('flyer actions', () => {
  it('publishes drafts and withdrawn flyers, withdraws and verifies published ones', () => {
    expect(canApplyFlyerAction('publish', 'draft')).toBe(true);
    expect(canApplyFlyerAction('publish', 'withdrawn')).toBe(true);
    expect(canApplyFlyerAction('publish', 'published')).toBe(false);
    expect(canApplyFlyerAction('withdraw', 'published')).toBe(true);
    expect(canApplyFlyerAction('withdraw', 'draft')).toBe(false);
    expect(canApplyFlyerAction('verify', 'published')).toBe(true);
    expect(canApplyFlyerAction('verify', 'withdrawn')).toBe(false);
  });
});

describe('what may be shown of a flyer', () => {
  it('shows pages only for an approved permission that allows redistribution', () => {
    expect(viewerAllowed(null)).toBe(false);
    expect(viewerAllowed({ status: 'pending', redistributionAllowed: true })).toBe(false);
    expect(viewerAllowed({ status: 'revoked', redistributionAllowed: true })).toBe(false);
    expect(viewerAllowed({ status: 'approved', redistributionAllowed: false })).toBe(false);
    expect(viewerAllowed({ status: 'approved', redistributionAllowed: true })).toBe(true);
  });

  it('keeps past flyers listed only where historical access is also permitted', () => {
    expect(historicalAccessAllowed({ status: 'approved', redistributionAllowed: true })).toBe(false);
    expect(historicalAccessAllowed({ status: 'approved', redistributionAllowed: true, historicalAccessAllowed: true })).toBe(true);
    expect(historicalAccessAllowed({ status: 'approved', redistributionAllowed: false, historicalAccessAllowed: true })).toBe(false);
    expect(historicalAccessAllowed({ status: 'revoked', redistributionAllowed: true, historicalAccessAllowed: true })).toBe(false);
  });

  it('explains to staff why the pages cannot be shown', () => {
    expect(viewerProblems(null, null)[0]).toMatch(/no source/);
    expect(viewerProblems('Feed', { status: 'pending', redistributionAllowed: false })).toEqual([
      'The permission of Feed is pending, not approved',
      'The permission of Feed does not allow republishing its content',
    ]);
    expect(viewerProblems('Feed', { status: 'approved', redistributionAllowed: true })).toEqual([]);
  });
});

describe('ISO weeks', () => {
  it('gives the Monday and Sunday of a week', () => {
    expect(isoWeekDates('2026-W48')).toEqual({ first: '2026-11-23', last: '2026-11-29' });
    expect(isoWeekDates('2026-W01')).toEqual({ first: '2025-12-29', last: '2026-01-04' });
    // 2026 starts on a Thursday: it has 53 weeks.
    expect(isoWeekDates('2026-W53')).toEqual({ first: '2026-12-28', last: '2027-01-03' });
    expect(isoWeekDates('2025-W53')).toBeNull();
    expect(isoWeekDates('2026-W00')).toBeNull();
    expect(isoWeekDates('2026-48')).toBeNull();
  });

  it('finds the week of a date, including around new year', () => {
    expect(isoWeekOf('2026-11-26')).toBe('2026-W48');
    expect(isoWeekOf('2026-11-23')).toBe('2026-W48');
    expect(isoWeekOf('2026-11-29')).toBe('2026-W48');
    expect(isoWeekOf('2025-12-29')).toBe('2026-W01');
    expect(isoWeekOf('2027-01-03')).toBe('2026-W53');
    expect(isoWeekOf('2021-01-01')).toBe('2020-W53');
    for (const week of ['2024-W01', '2024-W52', '2026-W10', '2026-W53', '2027-W01']) {
      const dates = isoWeekDates(week)!;
      expect(isoWeekOf(dates.first)).toBe(week);
      expect(isoWeekOf(dates.last)).toBe(week);
    }
  });
});
