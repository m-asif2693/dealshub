import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RegisterForm } from "@/components/account/auth-forms";
import { CityChoice } from "@/components/account/city-choice";
import { ListItemRow } from "@/components/shopper/list-forms";
import { AddToListForm, CompareButton, FavoriteButton, TrackPriceForm } from "@/components/shopper/shopper-controls";
import { registerAction } from "@/features/auth/account-actions";
import { addProductToListAction, toggleFavoriteAction, trackPriceAction, updateItemAction } from "@/features/shopper/actions";
import type { LocationTreeCountry } from "@/types/location";
import type { ShoppingListItem } from "@/types/shopper";
import { canada, ontario, toronto } from "../fixtures/locations";

jest.mock("@/features/auth/account-actions", () => ({
  registerAction: jest.fn(),
  requestPasswordResetAction: jest.fn(),
  resetPasswordAction: jest.fn(),
}));
jest.mock("@/features/shopper/actions", () => ({
  toggleFavoriteAction: jest.fn(),
  trackPriceAction: jest.fn(),
  deleteTrackingAction: jest.fn(),
  addProductToListAction: jest.fn(),
  updateItemAction: jest.fn(),
  removeItemAction: jest.fn(),
  addCustomItemAction: jest.fn(),
  createListAction: jest.fn(),
  updateListAction: jest.fn(),
}));

const tree: LocationTreeCountry[] = [{ ...canada, regions: [{ ...ontario, cities: [toronto] }] }];
const LOCATION = { country: "ca", region: "ontario", city: "toronto" };
const PRODUCT = "64b7f0c2a1b2c3d4e5f6d001";

function sent(mock: jest.Mock): Record<string, FormDataEntryValue> {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("The action was not called");
  return Object.fromEntries(call[1] as FormData);
}

beforeEach(() => window.localStorage.clear());

describe("registration", () => {
  it("lists the available cities by country and sends the account with its city", async () => {
    const user = userEvent.setup();
    jest.mocked(registerAction).mockResolvedValue({ status: "idle" });
    render(<RegisterForm tree={tree} defaultCity="ca/ontario/toronto" />);
    const city = screen.getByRole("combobox", { name: /^Your city/ });
    expect(city).toHaveValue("ca/ontario/toronto");
    expect(within(city).getByRole("group", { name: "Canada" })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Sam Shopper");
    await user.type(screen.getByRole("textbox", { name: "Email" }), "sam@example.test");
    await user.type(screen.getByLabelText(/^Password/), "a-long-shopper-passphrase");
    await user.type(screen.getByLabelText("Repeat the password"), "a-long-shopper-passphrase");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(sent(jest.mocked(registerAction))).toMatchObject({ name: "Sam Shopper", email: "sam@example.test", city: "ca/ontario/toronto", password: "a-long-shopper-passphrase" });
  });

  it("offers an empty choice when no city is required", () => {
    render(<CityChoice id="c" tree={tree} allowNone="No city chosen" />);
    expect(screen.getByRole("combobox")).toHaveValue("");
    expect(screen.getByRole("option", { name: "No city chosen" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Toronto, Ontario" })).toHaveValue("ca/ontario/toronto");
  });
});

describe("product tools", () => {
  it("saves and removes a favourite", async () => {
    const user = userEvent.setup();
    jest.mocked(toggleFavoriteAction).mockResolvedValue({ status: "success", message: "Saved." });
    const { rerender } = render(<FavoriteButton type="product" id={PRODUCT} saved={false} label="product" />);
    await user.click(screen.getByRole("button", { name: "Save product" }));
    expect(sent(jest.mocked(toggleFavoriteAction))).toEqual({ type: "product", id: PRODUCT, saved: "0" });
    rerender(<FavoriteButton type="product" id={PRODUCT} saved label="product" />);
    expect(screen.getByRole("button", { name: "Saved" })).toHaveAttribute("aria-pressed", "true");
  });

  it("tracks a price with a target in the current city", async () => {
    const user = userEvent.setup();
    jest.mocked(trackPriceAction).mockResolvedValue({ status: "success", message: "Tracking this price." });
    render(<TrackPriceForm productId={PRODUCT} location={LOCATION} currencyCode="CAD" per="item" tracking={null} />);
    await user.type(screen.getByRole("textbox", { name: /Target price \(CAD\)/ }), "3.50");
    await user.click(screen.getByRole("button", { name: "Track price" }));
    expect(sent(jest.mocked(trackPriceAction))).toEqual({ productId: PRODUCT, ...LOCATION, targetPrice: "3.50" });
    expect(await screen.findByRole("status")).toHaveTextContent("Tracking this price.");
  });

  it("shows an existing tracking and offers to stop it", () => {
    render(<TrackPriceForm productId={PRODUCT} location={LOCATION} currencyCode="CAD" per="kg" tracking={{ id: "t1", targetPriceMinor: 899, bestPriceMinor: 999 }} />);
    expect(screen.getByText("Tracking: alert at $8.99/kg or less.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop tracking" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update tracking" })).toBeInTheDocument();
  });

  it("adds to an existing list or a new one, in kg for products sold by weight", async () => {
    const user = userEvent.setup();
    jest.mocked(addProductToListAction).mockResolvedValue({ status: "success", message: "Added to your list.", existingId: "l1" });
    render(<AddToListForm productId={PRODUCT} location={LOCATION} soldByWeight lists={[{ id: "64b7f0c2a1b2c3d4e5f6c001", name: "Weekly" }]} />);
    expect(screen.queryByRole("textbox", { name: "Name of the new list" })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "List" }), "new");
    expect(screen.getByRole("textbox", { name: "Name of the new list" })).toHaveValue("Groceries");
    await user.click(screen.getByRole("button", { name: "Add to list" }));
    expect(sent(jest.mocked(addProductToListAction))).toMatchObject({ listId: "new", unit: "kg", quantity: "1", newListName: "Groceries", ...LOCATION });
    expect(await screen.findByRole("link", { name: "Open the list" })).toHaveAttribute("href", "/shopping-lists/l1");
  });

  it("keeps the comparison in this browser, at most four products", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("dealshub:compare", JSON.stringify(["a", "b", "c", "d"]));
    render(<CompareButton slug="milk-2-l" comparePath="/ca/ontario/toronto/compare" />);
    await user.click(screen.getByRole("button", { name: "Compare" }));
    expect(JSON.parse(window.localStorage.getItem("dealshub:compare")!)).toEqual(["b", "c", "d", "milk-2-l"]);
    expect(screen.getByRole("button", { name: "In comparison" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: "Compare 4 products" })).toHaveAttribute("href", "/ca/ontario/toronto/compare?products=b,c,d,milk-2-l");
  });
});

describe("a list item", () => {
  const item: ShoppingListItem = {
    id: "64b7f0c2a1b2c3d4e5f6e101",
    kind: "custom",
    productId: null,
    product: null,
    name: "Birthday candles",
    quantity: 2,
    unit: "pack",
    notes: "blue ones",
    preferredBrand: null,
    purchased: false,
    addedAt: "2026-11-26T10:00:00.000Z",
    cheapest: null,
  };

  it("marks an item as bought when its box is ticked, and says custom items are never priced", async () => {
    const user = userEvent.setup();
    jest.mocked(updateItemAction).mockResolvedValue({ status: "success", message: "Saved." });
    render(
      <ul>
        <ListItemRow listId="64b7f0c2a1b2c3d4e5f6c001" item={item} currencyCode="CAD" />
      </ul>,
    );
    expect(screen.getByText("Not in the catalogue")).toBeInTheDocument();
    expect(screen.getByText("Not priced: not a catalogue product.")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Bought: Birthday candles" }));
    expect(sent(jest.mocked(updateItemAction))).toMatchObject({ itemId: item.id, purchasedShown: "1", purchased: "on" });
  });
});
