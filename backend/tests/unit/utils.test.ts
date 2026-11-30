import { buildPaginationMeta, paginationQuerySchema, toSkipLimit } from '../../src/utils/pagination';
import { isValidSlug, slugify } from '../../src/utils/slug';
import { isValidTimeZone } from '../../src/utils/timezone';
import { TtlCache } from '../../src/utils/ttl-cache';

describe('slugify', () => {
  it.each([
    ['Prince Edward Island', 'prince-edward-island'],
    ['Québec', 'quebec'],
    ['Newfoundland and Labrador', 'newfoundland-and-labrador'],
    ['  Fruits & Vegetables  ', 'fruits-and-vegetables'],
    ['New York City', 'new-york-city'],
    ['---Milk 2L!!!', 'milk-2l'],
  ])('slugify(%p) === %p', (input, expected) => {
    expect(slugify(input)).toBe(expected);
    expect(isValidSlug(slugify(input))).toBe(true);
  });

  it('rejects malformed slugs', () => {
    expect(isValidSlug('Toronto')).toBe(false);
    expect(isValidSlug('new--york')).toBe(false);
    expect(isValidSlug('-toronto')).toBe(false);
    expect(isValidSlug('')).toBe(false);
  });
});

describe('isValidTimeZone', () => {
  it('accepts IANA zones and rejects anything else', () => {
    expect(isValidTimeZone('America/Toronto')).toBe(true);
    expect(isValidTimeZone('America/St_Johns')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });
});

describe('pagination', () => {
  it('applies defaults and bounds', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '50' })).toEqual({ page: 3, pageSize: 50 });
    expect(paginationQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('computes skip/limit and metadata', () => {
    expect(toSkipLimit({ page: 3, pageSize: 20 })).toEqual({ skip: 40, limit: 20 });
    expect(buildPaginationMeta(2, 20, 45)).toEqual({
      page: 2,
      pageSize: 20,
      totalItems: 45,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });
    expect(buildPaginationMeta(1, 20, 0)).toMatchObject({ totalPages: 0, hasNextPage: false, hasPreviousPage: false });
  });
});

describe('TtlCache', () => {
  it('expires entries after the TTL', () => {
    let now = 1_000;
    const cache = new TtlCache<string>(100, 10, () => now);
    cache.set('a', 'value');
    expect(cache.get('a')).toBe('value');
    now += 100;
    expect(cache.get('a')).toBeUndefined();
  });

  it('caches null values (negative caching) distinctly from misses', () => {
    const cache = new TtlCache<string | null>(1_000);
    cache.set('missing-city', null);
    expect(cache.has('missing-city')).toBe(true);
    expect(cache.get('missing-city')).toBeNull();
  });

  it('evicts the oldest entry when full', () => {
    const cache = new TtlCache<number>(10_000, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    expect(cache.has('a')).toBe(false);
    expect(cache.get('c')).toBe(3);
  });

  it('shares one load between concurrent misses', async () => {
    const cache = new TtlCache<number>(10_000);
    const loader = jest.fn(async () => 42);
    const results = await Promise.all([cache.getOrLoad('k', loader), cache.getOrLoad('k', loader)]);
    expect(results).toEqual([42, 42]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('does not cache failed loads', async () => {
    const cache = new TtlCache<number>(10_000);
    await expect(cache.getOrLoad('k', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(cache.getOrLoad('k', async () => 7)).resolves.toBe(7);
  });

  it('stores nothing when the TTL is zero', async () => {
    const cache = new TtlCache<number>(0);
    const loader = jest.fn(async () => 1);
    await cache.getOrLoad('k', loader);
    await cache.getOrLoad('k', loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
