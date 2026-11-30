import { cronProblem, enableProblems, isAdapterKey } from '../../src/modules/sources/source-rules';

const approved = {
  status: 'approved' as const,
  automatedCollectionAllowed: true,
  redistributionAllowed: true,
  robotsTxtReviewedAt: null,
  accessRestrictions: false,
};

describe('enabling a source (docs/DATA_COLLECTION.md §1)', () => {
  it('needs an approved permission that allows both automated collection and publication', () => {
    const feed = { collectionMethod: 'authorized_feed' as const, adapterKey: 'dealshub_feed_v1', endpointUrl: 'https://feeds.example.com/offers.json', retailerArchived: false };
    expect(enableProblems({ ...feed, permission: approved })).toEqual([]);
    expect(enableProblems({ ...feed, permission: { ...approved, status: 'pending' } })).toContain('The permission record is not approved');
    expect(enableProblems({ ...feed, permission: { ...approved, redistributionAllowed: false } })).toContain('The permission does not allow publishing the data');
    expect(enableProblems({ ...feed, permission: { ...approved, automatedCollectionAllowed: false } })).toContain('The permission does not allow automated collection');
    expect(enableProblems({ ...feed, endpointUrl: null, permission: approved })).toContain('The collector needs the address of the feed or API');
    expect(enableProblems({ ...feed, retailerArchived: true, permission: approved })).toContain('The retailer is archived');
  });

  it('never runs a website with access restrictions, or without a robots.txt review', () => {
    const scraping = { collectionMethod: 'permitted_scraping' as const, adapterKey: null, endpointUrl: 'https://www.example.com', retailerArchived: false };
    const problems = enableProblems({ ...scraping, permission: { ...approved, accessRestrictions: true } });
    expect(problems).toEqual(
      expect.arrayContaining([
        'robots.txt has not been reviewed',
        expect.stringContaining('restricts access'),
        'No collector exists for this source yet',
      ]),
    );
  });

  it('has nothing to run for offers copied by staff, and only known collectors run', () => {
    expect(enableProblems({ collectionMethod: 'manual', adapterKey: null, endpointUrl: null, retailerArchived: false, permission: approved })).toContain(
      'Offers from this source are copied by staff; there is nothing to run',
    );
    expect(isAdapterKey('dealshub_feed_v1')).toBe(true);
    expect(isAdapterKey('toString')).toBe(false);
    expect(isAdapterKey('some_retailer_scraper')).toBe(false);
  });
});

describe('collection schedules', () => {
  it('accepts standard cron patterns and refuses invalid or too frequent ones', () => {
    for (const pattern of ['0 6 * * *', '30 */6 * * *', '0 7 * * 1-5', '15,45 8 1 * *', '0 0 * * 0']) expect(cronProblem(pattern)).toBeNull();
    expect(cronProblem('0 6 * *')).toMatch(/5 fields/);
    expect(cronProblem('61 6 * * *')).toMatch(/minute/);
    expect(cronProblem('0 24 * * *')).toMatch(/hour/);
    expect(cronProblem('* * * * *')).toMatch(/every 15 minutes/);
    expect(cronProblem('*/5 * * * *')).toMatch(/every 15 minutes/);
    expect(cronProblem('*/15 * * * *')).toBeNull();
  });
});
