import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DealCard, expiryLabel } from "@/components/deals/deal-card";
import { OffersTable } from "@/components/deals/offers-table";
import { chartSeries, PriceHistoryChart, priceTicks, splitAtGaps } from "@/components/deals/price-history-chart";
import { PriceTag } from "@/components/deals/price-tag";
import { SearchBox } from "@/components/search/search-box";
import { fetchSuggestions } from "@/services/client/search-client";
import { memberDeal, multiBuyDeal, offers, priceHistory, saleDeal, thinHistory } from "../fixtures/deals";

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/services/client/search-client", () => ({ fetchSuggestions: jest.fn() }));

describe("PriceTag", () => {
  it("shows the sale price, the struck regular price, the discount (rounded down) and the unit price", () => {
    render(<PriceTag deal={saleDeal} />);
    expect(screen.getByText("$3.99")).toBeInTheDocument();
    expect(screen.getByText("$5.49").tagName).toBe("S");
    expect(screen.getByText("27% off")).toBeInTheDocument();
    expect(screen.getByText("$0.20 / 100 mL")).toBeInTheDocument();
  });

  it("states multi-buy totals and per-item prices, and labels member prices with their conditions", () => {
    const { rerender } = render(<PriceTag deal={multiBuyDeal} />);
    expect(screen.getByText("2 for $5.00")).toBeInTheDocument();
    expect(screen.getByText("$2.50 each")).toBeInTheDocument();
    rerender(<PriceTag deal={memberDeal} />);
    expect(screen.getByText("Member price: Loyalty card members")).toBeInTheDocument();
    // No regular price from the source: no discount is shown.
    expect(screen.queryByText(/% off/)).not.toBeInTheDocument();
  });
});

describe("DealCard", () => {
  it("links the product and store, and says when the offer ends and was verified", () => {
    render(<DealCard deal={saleDeal} />);
    expect(screen.getByRole("link", { name: /Natrel.*2% Milk/ })).toHaveAttribute("href", saleDeal.product.path);
    expect(screen.getByRole("link", { name: "Test Grocer Queen West" })).toHaveAttribute("href", saleDeal.store!.path);
    expect(screen.getByText("Ends Dec 1")).toBeInTheDocument();
    expect(screen.getByText("Verified Nov 26")).toBeInTheDocument();
  });

  it("never invents dates", () => {
    expect(expiryLabel({ startDate: null, expiryDate: null })).toBe("End date not stated");
    expect(expiryLabel({ startDate: "2026-12-03", expiryDate: "2026-12-09" }, true)).toBe("Starts Dec 3");
    render(<DealCard deal={multiBuyDeal} />);
    expect(screen.getByText("All Other Market stores in Toronto")).toBeInTheDocument();
  });
});

describe("OffersTable", () => {
  it("highlights the lowest price, shows the spread and keeps member prices apart", () => {
    render(<OffersTable offers={offers} productName="Natrel 2% Milk" cityName="Toronto" />);
    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(2);
    const rows = within(tables[0]!).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Other Market")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Lowest price")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText("Lowest price")).not.toBeInTheDocument();
    expect(screen.getByText("Lowest verified price").nextElementSibling).toHaveTextContent("$2.50");
    expect(screen.getByText("Price spread").nextElementSibling).toHaveTextContent("$1.49");
    expect(screen.getByRole("heading", { name: "Member prices" })).toBeInTheDocument();
    expect(within(tables[1]!).getByText("Member price: Loyalty card members")).toBeInTheDocument();
    expect(screen.getByText(/Prices are before tax, in CAD/)).toBeInTheDocument();
  });
});

describe("PriceHistoryChart", () => {
  it("splits series at gaps longer than 8 days and picks round price ticks", () => {
    const { shown } = chartSeries(priceHistory);
    expect(shown.map((series) => series.label)).toEqual(["Other Market (city-wide)", "Test Grocer, Queen West"]);
    expect(shown.map((series) => series.slot)).toEqual([0, 1]);
    const testGrocer = shown[1]!;
    expect(splitAtGaps(testGrocer.points).map((run) => run.length)).toEqual([2, 1]);
    expect(priceTicks(379, 449)).toEqual([350, 400, 450, 500]);
    expect(priceTicks(399, 399)[0]).toBeLessThan(399);
  });

  it("draws markers and joins only close checks, with a legend and a table of every observation", () => {
    const { container } = render(<PriceHistoryChart history={priceHistory} timeZone="America/Toronto" />);
    // Two runs for Test Grocer (one joined pair, one lone point) and one for Other Market.
    expect(container.querySelectorAll("polyline")).toHaveLength(2);
    expect(screen.getByRole("list", { name: "Legend" })).toHaveTextContent("Test Grocer, Queen West");
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(screen.getByRole("group", { name: /Price history chart/ })).toBeInTheDocument();
  });

  it("reads the prices at a date with the arrow keys", async () => {
    render(<PriceHistoryChart history={priceHistory} timeZone="America/Toronto" />);
    const chart = screen.getByRole("group", { name: /Price history chart/ });
    act(() => chart.focus());
    fireEvent.keyDown(chart, { key: "End" });
    expect(await screen.findByText(/Sat, Nov 21, 2026: Test Grocer, Queen West \$4\.29/)).toBeInTheDocument();
    fireEvent.keyDown(chart, { key: "Home" });
    expect(await screen.findByText(/Sun, Nov 1, 2026: Test Grocer, Queen West \$4\.49/)).toBeInTheDocument();
  });

  it("says when there is not enough history instead of drawing a misleading chart", () => {
    const { container } = render(<PriceHistoryChart history={thinHistory} timeZone="America/Toronto" />);
    expect(container.querySelector("svg[aria-hidden] polyline")).toBeNull();
    expect(screen.getByText(/Not enough history for a chart yet: 1 verified price on 1 day/)).toBeInTheDocument();
  });
});

describe("SearchBox", () => {
  const location = { country: "ca", region: "ontario", city: "toronto" };
  beforeEach(() => window.localStorage.clear());

  it("suggests products as people type and opens the chosen one with the keyboard", async () => {
    const user = userEvent.setup();
    jest.mocked(fetchSuggestions).mockResolvedValue([
      { type: "product", label: "Natrel 2% Milk", detail: "2 L", path: "/ca/ontario/toronto/products/natrel-2-percent-milk-2-l" },
      { type: "category", label: "Milk", detail: "Category", path: "/ca/ontario/toronto/categories/milk" },
    ]);
    render(<SearchBox searchPath="/ca/ontario/toronto/search" location={location} />);
    const input = screen.getByRole("combobox", { name: "Search products, brands and stores" });
    await user.type(input, "mil");
    expect(await screen.findByRole("option", { name: /Natrel 2% Milk/ })).toBeInTheDocument();
    expect(fetchSuggestions).toHaveBeenLastCalledWith(location, "mil", expect.any(AbortSignal));
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(input).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: /Milk Category/ }).id);
    await user.keyboard("{Enter}");
    expect(mockPush).toHaveBeenLastCalledWith("/ca/ontario/toronto/categories/milk");
  });

  it("searches on Enter, remembers the search in this browser and offers it again", async () => {
    const user = userEvent.setup();
    jest.mocked(fetchSuggestions).mockResolvedValue([]);
    render(<SearchBox searchPath="/ca/ontario/toronto/search" location={location} />);
    const input = screen.getByRole("combobox", { name: "Search products, brands and stores" });
    await user.type(input, "greek yogurt{Enter}");
    expect(mockPush).toHaveBeenLastCalledWith("/ca/ontario/toronto/search?q=greek%20yogurt");
    await user.clear(input);
    await waitFor(() => expect(screen.getByRole("option", { name: "greek yogurt" })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });
});
