import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ListingCreateForm } from "@/components/admin/listing-create-form";
import { PermissionForm } from "@/components/admin/permission-form";
import { SourceForm } from "@/components/admin/source-form";
import { createSourceAction, decidePermissionAction, resolveListingAction, updateSourceAction } from "@/features/admin/source-actions";
import type { AdminSource, ListingReview, SourceOptions } from "@/types/sources";
import { bakeryNode, dairyNode } from "../fixtures/catalogue";

jest.mock("@/features/admin/source-actions", () => ({
  createSourceAction: jest.fn(),
  updateSourceAction: jest.fn(),
  decidePermissionAction: jest.fn(),
  resolveListingAction: jest.fn(),
  createBrandAliasAction: jest.fn(),
  deleteBrandAliasAction: jest.fn(),
}));

const options: SourceOptions = {
  collectionMethods: [
    { value: "official_api", label: "Official retailer API" },
    { value: "authorized_feed", label: "Authorised data feed" },
    { value: "permitted_scraping", label: "Website collection with written permission" },
    { value: "manual", label: "Copied by staff (no collector)" },
  ],
  adapters: [{ key: "dealshub_feed_v1", label: "DealsHub feed format, version 1", methods: ["official_api", "authorized_feed", "partner_feed"] }],
};
const retailers = [{ id: "64b7f0c2a1b2c3d4e5f6a001", name: "Feed Grocer", countryCode: "CA" }];

const source: AdminSource = {
  id: "64b7f0c2a1b2c3d4e5f6e001",
  name: "Weekly offers feed",
  slug: "feed-grocer-weekly-offers-feed",
  retailer: { id: retailers[0]!.id, name: "Feed Grocer", countryCode: "CA", archived: false },
  countryCode: "CA",
  collectionMethod: "authorized_feed",
  adapterKey: "dealshub_feed_v1",
  adapterLabel: "DealsHub feed format, version 1",
  endpointUrl: "https://feeds.example.com/offers.json",
  requestsPerMinute: 6,
  schedule: { cron: "0 6 * * *", timezone: "America/Toronto" },
  staleAfterHours: 48,
  publishWithoutReview: false,
  notes: null,
  permission: {
    status: "pending",
    automatedCollectionAllowed: false,
    redistributionAllowed: false,
    historicalAccessAllowed: false,
    termsUrl: null,
    termsReviewedAt: null,
    robotsTxtReviewedAt: null,
    accessRestrictions: false,
    evidence: null,
    notes: null,
    decidedBy: null,
    decidedAt: null,
  },
  enabled: false,
  enableProblems: ["The permission record is not approved"],
  activeRun: null,
  lastRunAt: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  lastError: null,
  consecutiveFailures: 0,
  createdAt: "2026-11-26T10:00:00.000Z",
  updatedAt: "2026-11-26T10:00:00.000Z",
};

function sent(mock: jest.Mock): Record<string, FormDataEntryValue> {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("The action was not called");
  return Object.fromEntries(call[1] as FormData);
}

describe("SourceForm", () => {
  it("records a feed with its collector, schedule and rate limit", async () => {
    const user = userEvent.setup();
    jest.mocked(createSourceAction).mockResolvedValue({ status: "idle" });
    render(<SourceForm retailers={retailers} options={options} canApprove={false} />);
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Weekly offers feed");
    await user.selectOptions(screen.getByRole("combobox", { name: "Retailer" }), retailers[0]!.id);
    expect(screen.getByRole("combobox", { name: "Collector" })).toHaveValue("dealshub_feed_v1");
    await user.type(screen.getByRole("textbox", { name: /^Feed or API address/ }), "https://feeds.example.com/offers.json");
    await user.selectOptions(screen.getByRole("combobox", { name: "Collect" }), "daily_6");
    // Only super admins see the "publish without review" choice.
    expect(screen.queryByRole("checkbox", { name: /without a person's review/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save source" }));
    expect(sent(jest.mocked(createSourceAction))).toMatchObject({
      name: "Weekly offers feed",
      retailerId: retailers[0]!.id,
      collectionMethod: "authorized_feed",
      adapterKey: "dealshub_feed_v1",
      endpointUrl: "https://feeds.example.com/offers.json",
      requestsPerMinute: "6",
      schedulePreset: "daily_6",
      scheduleTimezone: "America/Toronto",
    });
  });

  it("offers no collector for website collection yet, and asks for a cron pattern only when custom", async () => {
    const user = userEvent.setup();
    render(<SourceForm retailers={retailers} options={options} canApprove />);
    await user.selectOptions(screen.getByRole("combobox", { name: "Collection method" }), "permitted_scraping");
    const collector = screen.getByRole("combobox", { name: "Collector" });
    expect(within(collector).getAllByRole("option").map((option) => option.textContent)).toEqual(["None yet"]);
    expect(screen.getByText(/No collector exists for this method yet/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Cron pattern/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Collect" }), "custom");
    expect(screen.getByRole("textbox", { name: /Cron pattern/ })).toBeInTheDocument();
    // Website collection can never publish without review.
    expect(screen.queryByRole("checkbox", { name: /without a person's review/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Collection method" }), "manual");
    expect(screen.queryByRole("combobox", { name: "Collector" })).not.toBeInTheDocument();
  });

  it("edits a source, showing the super admin's publishing choice", async () => {
    const user = userEvent.setup();
    jest.mocked(updateSourceAction).mockResolvedValue({ status: "success", message: "Source saved." });
    render(<SourceForm source={source} retailers={retailers} options={options} canApprove />);
    expect(screen.getByRole("combobox", { name: "Collect" })).toHaveValue("daily_6");
    await user.click(screen.getByRole("checkbox", { name: /without a person's review/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(sent(jest.mocked(updateSourceAction))).toMatchObject({ sourceId: source.id, publishWithoutReview: "on", publishWithoutReviewShown: "1" });
    expect(await screen.findByRole("status")).toHaveTextContent("Source saved.");
  });
});

describe("PermissionForm", () => {
  it("approves with what is allowed and the evidence; denying asks only for a reason", async () => {
    const user = userEvent.setup();
    jest.mocked(decidePermissionAction).mockResolvedValue({ status: "idle" });
    render(<PermissionForm source={source} />);
    await user.click(screen.getByRole("checkbox", { name: "Automated collection is allowed" }));
    await user.click(screen.getByRole("checkbox", { name: "Publishing the data is allowed" }));
    await user.type(screen.getByLabelText("Terms reviewed on"), "2026-11-20");
    await user.type(screen.getByRole("textbox", { name: /^Evidence of permission/ }), "Signed data agreement");
    // Website-only field is not shown for a feed.
    expect(screen.queryByLabelText("robots.txt reviewed on")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve permission" }));
    expect(sent(jest.mocked(decidePermissionAction))).toMatchObject({
      sourceId: source.id,
      decision: "approved",
      automatedCollectionAllowed: "on",
      redistributionAllowed: "on",
      termsReviewedAt: "2026-11-20",
      evidence: "Signed data agreement",
    });

    await user.click(screen.getByRole("radio", { name: "Deny" }));
    expect(screen.queryByRole("textbox", { name: /^Evidence/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deny permission" })).toBeInTheDocument();
  });

  it("offers revoking an approved permission", () => {
    render(<PermissionForm source={{ ...source, permission: { ...source.permission, status: "approved" } }} />);
    expect(screen.getAllByRole("radio").map((radio) => radio.getAttribute("value"))).toEqual(["approved", "revoked"]);
  });
});

describe("ListingCreateForm", () => {
  it("creates a product from the listing, prefilled with what the source sent", async () => {
    const user = userEvent.setup();
    jest.mocked(resolveListingAction).mockResolvedValue({ status: "idle" });
    const review = {
      id: "64b7f0c2a1b2c3d4e5f6f001",
      listing: { name: "Oat Drink Barista", brand: "Oatly", size: "946 mL", barcode: null, url: null },
      retailer: { id: "r", name: "Feed Grocer", countryCode: "CA" },
    } as unknown as ListingReview;
    render(<ListingCreateForm review={review} categories={[dairyNode, bakeryNode]} />);
    expect(screen.getByRole("textbox", { name: /^Product name/ })).toHaveValue("Oat Drink Barista");
    await user.selectOptions(screen.getByRole("combobox", { name: "Category" }), dairyNode.id);
    await user.click(screen.getByRole("button", { name: "Create product and link" }));
    expect(sent(jest.mocked(resolveListingAction))).toEqual({
      reviewId: review.id,
      decision: "create",
      name: "Oat Drink Barista",
      brand: "Oatly",
      size: "946 mL",
      categoryId: dairyNode.id,
    });
  });
});
