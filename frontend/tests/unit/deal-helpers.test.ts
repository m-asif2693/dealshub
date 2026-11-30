import { dealDates, dealPlace, dealPrice, dealSaving } from "@/features/admin/deal-display";
import { activeFilterKeys, dealsHref, isFilteredView, parseDealQuery, toDealListParams, withoutFilter } from "@/features/deals/deal-query";
import { clearRecentSearches, readRecentSearches, rememberSearch } from "@/features/search/recent-searches";
import { formatCalendarDate, formatDiscount, formatMoney, formatShortDate, formatUnitPrice } from "@/lib/format";
import { productWithOffers } from "@/lib/json-ld";
import { adminDeal } from "../fixtures/deals";

describe("price formatting", () => {
  it("formats minor units, unit prices and discounts without overstating them", () => {
    expect(formatMoney(399, "CAD")).toBe("$3.99");
    expect(formatMoney(100_000, "USD")).toBe("$1,000.00");
    expect(formatUnitPrice({ amount: "0.200", per: "100 mL" }, "CAD")).toBe("$0.20 / 100 mL");
    expect(formatUnitPrice({ amount: "0.299", per: "100 g" }, "CAD")).toBe("$0.299 / 100 g");
    // 27.99% is shown as 27%, never rounded up.
    expect(formatDiscount(27.99)).toBe("27% off");
    expect(formatDiscount(80)).toBe("80% off");
  });

  it("shows store calendar dates as entered and instants in the place's time zone", () => {
    expect(formatCalendarDate("2026-12-01")).toBe("Dec 1");
    expect(formatCalendarDate("2026-12-01", "en-CA", true)).toBe("Dec 1, 2026");
    // 03:00 UTC on Nov 26 is still Nov 25 in Toronto.
    expect(formatShortDate("2026-11-26T03:00:00.000Z", "America/Toronto")).toBe("Nov 25");
  });
});

describe("deal page query", () => {
  it("keeps valid filters and drops invalid ones instead of forwarding them", () => {
    const { filters, page } = parseDealQuery({
      q: "  milk ",
      category: "dairy-and-eggs",
      retailer: "Not A Slug!",
      dealType: "toString",
      minDiscount: "25",
      maxPrice: "4.999",
      expiresWithin: "3",
      timing: "current",
      sort: "discount_desc",
      page: "2",
    });
    expect(filters).toEqual({ q: "milk", category: "dairy-and-eggs", minDiscount: "25", expiresWithin: "3" });
    expect(page).toBe(2);
    expect(parseDealQuery({ page: "0" }).page).toBe(1);
    expect(parseDealQuery({ sort: "price_asc", timing: "upcoming", maxPrice: "5.5" }).filters).toEqual({ sort: "price_asc", timing: "upcoming", maxPrice: "5.5" });
  });

  it("builds links that keep the other filters, and API parameters with defaults", () => {
    const filters = { category: "dairy-and-eggs", retailer: "test-grocer", sort: "price_asc" };
    expect(dealsHref("/ca/ontario/toronto/deals", filters, 3)).toBe("/ca/ontario/toronto/deals?category=dairy-and-eggs&retailer=test-grocer&sort=price_asc&page=3");
    expect(dealsHref("/ca/ontario/toronto/deals", withoutFilter(filters, "retailer"))).toBe("/ca/ontario/toronto/deals?category=dairy-and-eggs&sort=price_asc");
    expect(dealsHref("/ca/ontario/toronto/deals", {})).toBe("/ca/ontario/toronto/deals");
    expect(activeFilterKeys({ q: "milk", sort: "newest", store: "x" })).toEqual(["store"]);
    expect(isFilteredView({})).toBe(false);
    expect(isFilteredView({ sort: "newest" })).toBe(true);
    expect(toDealListParams({ minDiscount: "25" }, 1)).toEqual({ minDiscount: 25, timing: "current", sort: "discount_desc", page: 1 });
  });
});

describe("recent searches", () => {
  beforeEach(() => window.localStorage.clear());

  it("keeps the last five searches, newest first, once each", () => {
    for (const query of ["milk", "eggs", "bread", "Milk", "rice", "pasta", "apples"]) rememberSearch(query);
    expect(readRecentSearches()).toEqual(["apples", "pasta", "rice", "Milk", "bread"]);
    clearRecentSearches();
    expect(readRecentSearches()).toEqual([]);
  });

  it("survives unreadable or blocked storage", () => {
    window.localStorage.setItem("dealshub.recentSearches", "{not json");
    expect(readRecentSearches()).toEqual([]);
    const setItem = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(rememberSearch("milk")).toEqual(["milk"]);
    setItem.mockRestore();
  });
});

describe("admin deal display", () => {
  it("describes where, how much and when", () => {
    expect(dealPlace(adminDeal)).toBe("Test Grocer Queen West");
    expect(dealPlace({ ...adminDeal, scope: "city", store: null })).toBe("All Test Grocer stores in Toronto");
    expect(dealPlace({ ...adminDeal, scope: "national", store: null })).toBe("Test Grocer stores nationwide (1 city)");
    expect(dealPrice(adminDeal)).toBe("$3.99");
    expect(dealPrice({ ...adminDeal, promotionType: "multi_buy", multiBuyQuantity: 2, salePriceMinor: 500, effectivePriceMinor: 250 })).toBe("2 for $5.00 ($2.50 each)");
    expect(dealPrice({ ...adminDeal, priceUnit: "lb", salePriceMinor: 69 })).toBe("$0.69/lb");
    expect(dealSaving(adminDeal)).toBe("Regular $5.49 · 27% off");
    expect(dealSaving({ ...adminDeal, regularPriceMinor: null })).toBeNull();
    expect(dealDates(adminDeal)).toBe("Nov 25 – Dec 1, 2026");
    expect(dealDates({ startDate: null, expiryDate: null })).toBe("Dates not stated");
    expect(dealDates({ startDate: "2026-11-25", expiryDate: null })).toBe("From Nov 25, 2026 (end not stated)");
  });
});

describe("product structured data", () => {
  it("lists the lowest and highest verified prices as an AggregateOffer", () => {
    const data = productWithOffers(
      { name: "Natrel 2% Milk", brand: "Natrel", description: null, path: "/ca/ontario/toronto/products/natrel-2-percent-milk-2-l", imageUrl: null, gtin: "00055872000102" },
      { lowPriceMinor: 250, highPriceMinor: 399, offerCount: 2, currencyCode: "CAD" },
      new URL("https://dealshub.example"),
    );
    expect(data).toEqual({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Natrel 2% Milk",
      url: "https://dealshub.example/ca/ontario/toronto/products/natrel-2-percent-milk-2-l",
      brand: { "@type": "Brand", name: "Natrel" },
      gtin: "00055872000102",
      offers: { "@type": "AggregateOffer", priceCurrency: "CAD", lowPrice: "2.50", highPrice: "3.99", offerCount: 2 },
    });
  });
});
