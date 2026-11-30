import {
  type BasketItem,
  type BasketOffer,
  cheapestLines,
  lineCost,
  optimizeBasket,
  singleStoreBaskets,
} from '../../src/modules/shopping-lists/basket-optimizer';

const offer = (overrides: Partial<BasketOffer>): BasketOffer => ({
  dealId: 'd1',
  productId: 'milk',
  retailerId: 'r1',
  storeId: null,
  promotionType: 'sale',
  priceUnit: 'item',
  salePriceMinor: 399,
  multiBuyQuantity: null,
  regularPriceMinor: null,
  ...overrides,
});

const item = (overrides: Partial<BasketItem>): BasketItem => ({ id: 'i1', productId: 'milk', name: 'Milk', quantity: 1, unit: 'item', ...overrides });

describe('pricing one line', () => {
  it('multiplies item prices by the quantity, with the regular price for savings', () => {
    expect(lineCost(item({ quantity: 3 }), offer({ regularPriceMinor: 549 }))).toEqual({ dealId: 'd1', costMinor: 1197, regularCostMinor: 1647 });
    expect(lineCost(item({ quantity: 2 }), offer({}))).toEqual({ dealId: 'd1', costMinor: 798, regularCostMinor: null });
  });

  it('applies a multi-buy price to full bundles only; the rest needs the regular price', () => {
    const twoForFive = offer({ promotionType: 'multi_buy', salePriceMinor: 500, multiBuyQuantity: 2, regularPriceMinor: 349 });
    expect(lineCost(item({ quantity: 2 }), twoForFive)?.costMinor).toBe(500);
    expect(lineCost(item({ quantity: 3 }), twoForFive)?.costMinor).toBe(849);
    expect(lineCost(item({ quantity: 1 }), twoForFive)?.costMinor).toBe(349);
    // Without a stated regular price, an odd quantity cannot be priced (never guessed).
    expect(lineCost(item({ quantity: 3 }), { ...twoForFive, regularPriceMinor: null })).toBeNull();
    expect(lineCost(item({ quantity: 4 }), { ...twoForFive, regularPriceMinor: null })?.costMinor).toBe(1000);
  });

  it('converts between kg and lb for products sold by weight, and nothing else', () => {
    const perKg = offer({ productId: 'apples', priceUnit: 'kg', salePriceMinor: 440, regularPriceMinor: 660 });
    expect(lineCost(item({ productId: 'apples', quantity: 1.5, unit: 'kg' }), perKg)).toEqual({ dealId: 'd1', costMinor: 660, regularCostMinor: 990 });
    // 2 lb = 0.907 kg -> 4.40 * 0.907 = 3.99
    expect(lineCost(item({ productId: 'apples', quantity: 2, unit: 'lb' }), perKg)?.costMinor).toBe(399);
    const perLb = offer({ productId: 'apples', priceUnit: 'lb', salePriceMinor: 199 });
    expect(lineCost(item({ productId: 'apples', quantity: 1, unit: 'kg' }), perLb)?.costMinor).toBe(439);
    // Packages are never priced by weight and the other way round.
    expect(lineCost(item({ productId: 'apples', quantity: 1, unit: 'item' }), perKg)).toBeNull();
    expect(lineCost(item({ quantity: 1, unit: 'kg' }), offer({}))).toBeNull();
  });

  it('never prices custom items, other products, member prices or partial packages', () => {
    expect(lineCost(item({ productId: null, unit: null }), offer({}))).toBeNull();
    expect(lineCost(item({ productId: 'eggs' }), offer({}))).toBeNull();
    expect(lineCost(item({}), offer({ promotionType: 'member_price' }))).toBeNull();
    expect(lineCost(item({ quantity: 1.5 }), offer({}))).toBeNull();
  });

  it('picks the cheapest offer for each item', () => {
    const lines = cheapestLines([item({})], [offer({ dealId: 'a', salePriceMinor: 450 }), offer({ dealId: 'b', salePriceMinor: 399 })]);
    expect(lines.get('i1')?.dealId).toBe('b');
  });
});

describe('the cheapest basket', () => {
  const items: BasketItem[] = [
    item({ id: 'milk', productId: 'milk' }),
    item({ id: 'eggs', productId: 'eggs' }),
    item({ id: 'bread', productId: 'bread' }),
    item({ id: 'candles', productId: null, unit: null, name: 'Birthday candles' }),
  ];
  const stores = [
    { id: 'a1', retailerId: 'A' },
    { id: 'a2', retailerId: 'A' },
    { id: 'b1', retailerId: 'B' },
  ];
  const offers: BasketOffer[] = [
    // Retailer A, all its stores: milk and eggs.
    offer({ dealId: 'a-milk', retailerId: 'A', productId: 'milk', salePriceMinor: 399, regularPriceMinor: 499 }),
    offer({ dealId: 'a-eggs', retailerId: 'A', productId: 'eggs', salePriceMinor: 450 }),
    // Store a2 only: bread.
    offer({ dealId: 'a2-bread', retailerId: 'A', storeId: 'a2', productId: 'bread', salePriceMinor: 300 }),
    // Retailer B: cheaper eggs, bread.
    offer({ dealId: 'b-eggs', retailerId: 'B', productId: 'eggs', salePriceMinor: 350 }),
    offer({ dealId: 'b-bread', retailerId: 'B', productId: 'bread', salePriceMinor: 250 }),
  ];

  it('prices the list at each store and never treats missing items as free', () => {
    const baskets = singleStoreBaskets(items, offers, stores);
    expect(baskets.map((basket) => [basket.storeIds, basket.totalMinor, basket.missingItemIds, basket.complete])).toEqual([
      [['a2'], 1149, ['candles'], false],
      // Same coverage: the cheaper basket first.
      [['b1'], 600, ['milk', 'candles'], false],
      [['a1'], 849, ['bread', 'candles'], false],
    ]);
    expect(baskets[0]!.savingsMinor).toBe(100);
  });

  it('splits the list across stores when it is cheaper, within the number of stores allowed', () => {
    const two = optimizeBasket(items, offers, stores, { maxStores: 2, preferredStoreIds: [], minCoveragePercent: 0 });
    // Milk at A (3.99), eggs and bread at B (3.50 + 2.50).
    expect(two.plan?.totalMinor).toBe(999);
    expect(two.plan?.lines.map((line) => [line.itemId, line.dealId])).toEqual([
      ['milk', 'a-milk'],
      ['eggs', 'b-eggs'],
      ['bread', 'b-bread'],
    ]);
    expect(two.plan?.coveragePercent).toBe(75);
    expect(two.plan?.complete).toBe(false);
    expect(two.tradeOffs.map(({ stores: count, plan }) => [count, plan.totalMinor])).toEqual([
      [1, 1149],
      [2, 999],
    ]);

    const one = optimizeBasket(items, offers, stores, { maxStores: 1, preferredStoreIds: [], minCoveragePercent: 0 });
    expect(one.plan?.totalMinor).toBe(1149);
    expect(one.plan?.basketIndices).toHaveLength(1);
  });

  it('keeps to preferred stores and reports when no plan reaches the minimum coverage', () => {
    const preferred = optimizeBasket(items, offers, stores, { maxStores: 2, preferredStoreIds: ['b1'], minCoveragePercent: 0 });
    expect(preferred.plan?.lines.map((line) => line.dealId)).toEqual(['b-eggs', 'b-bread']);
    const strict = optimizeBasket(items, offers, stores, { maxStores: 2, preferredStoreIds: [], minCoveragePercent: 100 });
    expect(strict.plan).toBeNull();
    expect(strict.belowMinimumCoverage).toBe(true);
    expect(optimizeBasket(items, [], stores, { maxStores: 2, preferredStoreIds: [], minCoveragePercent: 0 })).toMatchObject({ plan: null, tradeOffs: [], belowMinimumCoverage: false });
  });

  it('groups stores with identical prices', () => {
    const areaOnly = offers.filter((candidate) => candidate.storeId === null && candidate.retailerId === 'A');
    const baskets = singleStoreBaskets(items, areaOnly, stores);
    expect(baskets).toHaveLength(1);
    expect(baskets[0]!.storeIds).toEqual(['a1', 'a2']);
  });
});
