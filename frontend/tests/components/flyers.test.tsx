import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DealForm } from "@/components/admin/deal-form";
import { FlyerForm } from "@/components/admin/flyer-form";
import { FlyerPageList } from "@/components/admin/flyer-pages";
import { FlyerCard, flyerValidity } from "@/components/flyers/flyer-card";
import { createDealAction } from "@/features/admin/deal-actions";
import { flyerDealSummary, flyerPlace } from "@/features/admin/flyer-display";
import { createFlyerAction } from "@/features/admin/flyer-actions";
import { formatDateRange } from "@/lib/format";
import type { AdminFlyerPage, Flyer } from "@/types/flyers";
import { adminCanada } from "../fixtures/admin";

jest.mock("@/features/admin/flyer-actions", () => ({
  createFlyerAction: jest.fn(),
  updateFlyerAction: jest.fn(),
  flyerDecisionAction: jest.fn(),
  deleteFlyerAction: jest.fn(),
  uploadFlyerPageAction: jest.fn(),
  removeFlyerPageAction: jest.fn(),
  moveFlyerPageAction: jest.fn(),
}));
jest.mock("@/features/admin/deal-actions", () => ({
  createDealAction: jest.fn(),
  updateDealAction: jest.fn(),
  dealReviewAction: jest.fn(),
  deleteDealAction: jest.fn(),
}));

const RETAILER = "64b7f0c2a1b2c3d4e5f6a001";
const TORONTO = adminCanada.regions[0]!.cities[0]!.id;
const retailers = [{ id: RETAILER, name: "Corner Grocer", countryCode: "CA" }];
const stores = [{ id: "64b7f0c2a1b2c3d4e5f6b001", name: "Corner Grocer Annex", retailerId: RETAILER, city: "Toronto" }];
const sources = [
  { id: "64b7f0c2a1b2c3d4e5f6e001", name: "Flyers from the retailer", retailerId: RETAILER, permissionStatus: "approved", redistributionAllowed: true },
  { id: "64b7f0c2a1b2c3d4e5f6e002", name: "Pending agreement", retailerId: RETAILER, permissionStatus: "pending", redistributionAllowed: false },
];

function sent(mock: jest.Mock): Record<string, FormDataEntryValue> {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("The action was not called");
  return Object.fromEntries(call[1] as FormData);
}

const flyer: Flyer = {
  id: "64b7f0c2a1b2c3d4e5f6f001",
  slug: "corner-grocer-weekly-flyer-2026-11-20",
  title: "Weekly flyer",
  path: "/ca/ontario/toronto/flyers/corner-grocer-weekly-flyer-2026-11-20",
  timing: "current",
  startDate: "2026-11-20",
  expiryDate: "2026-11-26",
  startsAt: "2026-11-20T05:00:00.000Z",
  expiresAt: "2026-11-27T05:00:00.000Z",
  timezone: "America/Toronto",
  currencyCode: "CAD",
  scope: "city",
  placeLabel: "All Corner Grocer stores in Toronto",
  retailer: { id: RETAILER, slug: "corner-grocer", name: "Corner Grocer", logoUrl: null },
  store: null,
  flyerUrl: "https://www.example.com/flyer",
  documentUrl: null,
  lastVerifiedAt: "2026-11-25T15:00:00.000Z",
  viewer: { allowed: false, pageCount: 0 },
  cover: null,
};

describe("FlyerCard", () => {
  it("shows the printed dates, the area and the link to the original, without copying any image", () => {
    render(<FlyerCard flyer={flyer} />);
    expect(screen.getByRole("heading", { name: "Weekly flyer" })).toBeInTheDocument();
    expect(screen.getByText("Valid Nov 20 – Nov 26")).toBeInTheDocument();
    expect(screen.getByText("All Corner Grocer stores in Toronto")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Original flyer/ })).toHaveAttribute("href", "https://www.example.com/flyer");
    expect(screen.queryByRole("img", { hidden: false })).not.toBeInTheDocument();
  });

  it("shows the cover only when the source permits it, and labels upcoming flyers", () => {
    const cover = { id: "p1", number: 1, url: "/api/v1/media/flyer-pages/a.webp", thumbnailUrl: "/api/v1/media/flyer-pages/a-thumb.webp", width: 1350, height: 1800, thumbnailWidth: 270, thumbnailHeight: 360 };
    const { container } = render(<FlyerCard flyer={{ ...flyer, timing: "upcoming", viewer: { allowed: true, pageCount: 4 }, cover }} />);
    expect(container.querySelector("img")).toHaveAttribute("src", cover.thumbnailUrl);
    expect(screen.getByText("Upcoming")).toBeInTheDocument();
    expect(flyerValidity({ timing: "expired", startDate: "2026-12-28", expiryDate: "2027-01-03" })).toBe("Ended: Dec 28, 2026 – Jan 3, 2027");
  });
});

describe("FlyerForm", () => {
  it("records a flyer with its area, dates, link and source, and explains what the source permits", async () => {
    const user = userEvent.setup();
    jest.mocked(createFlyerAction).mockResolvedValue({ status: "idle" });
    render(<FlyerForm retailers={retailers} stores={stores} countries={[adminCanada]} sources={sources} />);
    expect(screen.getByRole("combobox", { name: "Retailer" })).toHaveValue(RETAILER);
    await user.type(screen.getByRole("textbox", { name: /^Link to the original flyer/ }), "https://www.example.com/flyer");
    await user.selectOptions(screen.getByRole("combobox", { name: "City" }), TORONTO);
    await user.type(screen.getByLabelText("First day"), "2026-11-20");
    await user.type(screen.getByLabelText("Last day"), "2026-11-26");
    const source = screen.getByRole("combobox", { name: /^Source/ });
    expect(within(source).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "No source (details and link only)",
      "Flyers from the retailer (pages may be shown)",
      "Pending agreement (permission pending, no pages)",
    ]);
    expect(screen.getByText(/Page images need a source/)).toBeInTheDocument();
    await user.selectOptions(source, sources[1]!.id);
    expect(screen.getByText(/does not allow showing the flyer pages/)).toBeInTheDocument();
    await user.selectOptions(source, sources[0]!.id);
    expect(screen.getByText(/allows showing the flyer pages/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(sent(jest.mocked(createFlyerAction))).toMatchObject({
      retailerId: RETAILER,
      title: "Weekly flyer",
      scope: "city",
      cityId: TORONTO,
      flyerUrl: "https://www.example.com/flyer",
      startDate: "2026-11-20",
      expiryDate: "2026-11-26",
      sourceId: sources[0]!.id,
    });
  });
});

describe("FlyerPageList", () => {
  const page = (number: number): AdminFlyerPage => ({
    id: `64b7f0c2a1b2c3d4e5f6c00${number}`,
    number,
    url: `/api/v1/media/flyer-pages/${number}.webp`,
    thumbnailUrl: `/api/v1/media/flyer-pages/${number}-thumb.webp`,
    width: 1350,
    height: 1800,
    thumbnailWidth: 270,
    thumbnailHeight: 360,
    bytes: 245_000,
    uploadedAt: "2026-11-26T10:00:00.000Z",
  });

  it("lists the pages in order with move and remove controls; the first cannot move up", () => {
    render(<FlyerPageList flyerId="64b7f0c2a1b2c3d4e5f6f001" pages={[page(1), page(2)]} canWrite />);
    expect(screen.getAllByRole("img").map((image) => image.getAttribute("alt"))).toEqual(["Page 1", "Page 2"]);
    expect(screen.getByRole("button", { name: "Move page 1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move page 1 down" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Move page 2 down" })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(2);
  });

  it("shows no controls to readers", () => {
    render(<FlyerPageList flyerId="64b7f0c2a1b2c3d4e5f6f001" pages={[page(1)]} canWrite={false} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("offers taken from a flyer", () => {
  it("starts the deal form with the flyer's retailer, area, dates and link, and sends the flyer and page", async () => {
    const user = userEvent.setup();
    jest.mocked(createDealAction).mockResolvedValue({ status: "idle" });
    const product = { id: "64b7f0c2a1b2c3d4e5f6d001", displayName: "Natrel 2% Milk", size: "2 L", soldBy: "package", countryCodes: ["CA"] };
    render(
      <DealForm
        product={product}
        retailers={retailers}
        stores={stores}
        countries={[adminCanada]}
        canReview={false}
        flyer={{
          id: flyer.id,
          title: "Weekly flyer",
          retailerId: RETAILER,
          scope: "city",
          storeId: null,
          cityId: TORONTO,
          regionId: null,
          startDate: "2026-11-20",
          expiryDate: "2026-11-26",
          flyerUrl: "https://www.example.com/flyer",
          pageCount: 6,
        }}
      />,
    );
    expect(screen.getByRole("combobox", { name: "The price applies to" })).toHaveValue("city");
    expect(screen.getByRole("combobox", { name: "City" })).toHaveValue(TORONTO);
    expect(screen.getByLabelText(/^First day/)).toHaveValue("2026-11-20");
    expect(screen.getByRole("textbox", { name: /^Link to the offer/ })).toHaveValue("https://www.example.com/flyer");
    expect(screen.getByText("The flyer has 6 pages.")).toBeInTheDocument();
    await user.type(screen.getByRole("spinbutton", { name: /Page in “Weekly flyer”/ }), "3");
    await user.type(screen.getByRole("textbox", { name: /^Sale price/ }), "3.49");
    await user.click(screen.getByRole("button", { name: "Save deal" }));
    expect(sent(jest.mocked(createDealAction))).toMatchObject({ flyerId: flyer.id, flyerPage: "3", scope: "city", cityId: TORONTO, salePrice: "3.49", startDate: "2026-11-20" });
  });
});

describe("flyer display helpers", () => {
  it("describes dates, areas and offers in words", () => {
    expect(formatDateRange("2026-11-20", "2026-11-26")).toBe("Nov 20 – Nov 26");
    const base = { retailer: { id: RETAILER, name: "Corner Grocer", countryCode: "CA", enabled: true, archived: false }, store: null, region: null, cities: [] };
    expect(flyerPlace({ ...base, scope: "city", cities: [{ id: TORONTO, name: "Toronto" }] })).toBe("All stores in Toronto");
    expect(flyerPlace({ ...base, scope: "region", region: { id: "r1", name: "Ontario" } })).toBe("All stores in Ontario");
    expect(flyerPlace({ ...base, scope: "national" })).toBe("All stores in CA");
    expect(flyerDealSummary({})).toBe("No offers taken yet");
    expect(flyerDealSummary({ active: 2, pending_review: 1, rejected: 1 })).toBe("4 deals (2 live, 1 waiting for review)");
  });
});
