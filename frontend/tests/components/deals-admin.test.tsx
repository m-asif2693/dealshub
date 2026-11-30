import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DealForm } from "@/components/admin/deal-form";
import { DealReviewActions } from "@/components/admin/deal-review-actions";
import { createDealAction, dealReviewAction, deleteDealAction, updateDealAction } from "@/features/admin/deal-actions";
import { adminCanada } from "../fixtures/admin";
import { adminDeal } from "../fixtures/deals";

jest.mock("@/features/admin/deal-actions", () => ({
  createDealAction: jest.fn(),
  updateDealAction: jest.fn(),
  dealReviewAction: jest.fn(),
  deleteDealAction: jest.fn(),
}));

const product = { id: adminDeal.product.id, displayName: "Natrel 2% Milk", size: "2 L", soldBy: "package", countryCodes: ["CA"] };
const retailers = [
  { id: adminDeal.retailer.id, name: "Test Grocer", countryCode: "CA" },
  { id: "64b7f0c2a1b2c3d4e5f6a099", name: "US Market", countryCode: "US" },
];
const stores = [
  { id: adminDeal.store!.id, name: "Test Grocer Queen West", retailerId: adminDeal.retailer.id, city: "Toronto" },
  { id: "64b7f0c2a1b2c3d4e5f6b099", name: "US Market Main Street", retailerId: "64b7f0c2a1b2c3d4e5f6a099", city: "New York" },
];

function lastFormData(mock: jest.Mock): Record<string, FormDataEntryValue> {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("The action was not called");
  return Object.fromEntries(call[1] as FormData);
}

describe("DealForm", () => {
  it("offers only retailers of the product's countries and sends the deal with its source", async () => {
    const user = userEvent.setup();
    jest.mocked(createDealAction).mockResolvedValue({ status: "idle" });
    render(<DealForm product={product} retailers={retailers} stores={stores} countries={[adminCanada]} canReview={false} />);

    const retailer = screen.getByRole("combobox", { name: "Retailer" });
    expect(within(retailer).queryByRole("option", { name: /US Market/ })).not.toBeInTheDocument();
    // The only possible retailer is preselected; its stores are offered.
    expect(retailer).toHaveValue(adminDeal.retailer.id);
    await user.selectOptions(screen.getByRole("combobox", { name: "Store" }), adminDeal.store!.id);
    expect(screen.queryByRole("option", { name: /US Market Main Street/ })).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: /^Sale price/ }), "3.99");
    await user.type(screen.getByRole("textbox", { name: /^Regular price/ }), "5.49");
    fireEvent.change(screen.getByLabelText(/^Last day/), { target: { value: "2026-12-01" } });
    await user.type(screen.getByRole("textbox", { name: /^Link to the offer/ }), "https://www.example.com/flyer");
    // Without review rights, the deal goes to the review queue.
    expect(screen.queryByRole("checkbox", { name: /Publish now/ })).not.toBeInTheDocument();
    expect(screen.getByText(/A data reviewer checks every deal against its source/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save deal" }));

    const sent = lastFormData(jest.mocked(createDealAction));
    expect(sent).toMatchObject({
      productId: product.id,
      retailerId: adminDeal.retailer.id,
      scope: "store",
      storeId: adminDeal.store!.id,
      promotionType: "sale",
      salePrice: "3.99",
      regularPrice: "5.49",
      startDate: "",
      expiryDate: "2026-12-01",
      sourceUrl: "https://www.example.com/flyer",
    });
    expect(sent).not.toHaveProperty("publish");
    expect(sent).not.toHaveProperty("priceUnit");
  });

  it("asks where a retailer-wide price applies, and what a multi-buy bundle holds", async () => {
    const user = userEvent.setup();
    render(<DealForm product={product} retailers={retailers} stores={stores} countries={[adminCanada]} canReview />);
    await user.selectOptions(screen.getByRole("combobox", { name: "The price applies to" }), "region");
    expect(screen.queryByRole("combobox", { name: "Store" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("combobox", { name: "Province or territory" })).getByRole("option", { name: "Ontario" })).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Type of offer" }), "multi_buy");
    expect(screen.getByRole("spinbutton", { name: "Items in the bundle" })).toHaveValue(2);
    expect(screen.getByRole("textbox", { name: /^Bundle price/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Type of offer" }), "member_price");
    // Conditions become required for member prices.
    expect(screen.getByRole("textbox", { name: "Conditions" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Publish now/ })).not.toBeChecked();
  });

  it("asks for an explicit confirmation when the API finds the discount unusually large", async () => {
    const user = userEvent.setup();
    jest.mocked(createDealAction).mockResolvedValueOnce({
      status: "error",
      message: "A 90% discount is unusual. Check both prices against the source, then confirm.",
      fieldErrors: { salePrice: "A 90% discount is unusual. Check both prices against the source, then confirm." },
      confirmationRequired: "large_discount",
    });
    render(<DealForm product={product} retailers={retailers} stores={stores} countries={[adminCanada]} canReview />);
    await user.type(screen.getByRole("textbox", { name: /^Sale price/ }), "0.50");
    await user.type(screen.getByRole("textbox", { name: /^Regular price/ }), "5.00");
    await user.click(screen.getByRole("button", { name: "Save deal" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("A 90% discount is unusual");
    // What was typed is kept.
    expect(screen.getByRole("textbox", { name: /^Sale price/ })).toHaveValue("0.50");
    await user.click(screen.getByRole("checkbox", { name: /this discount is real/ }));
    await user.click(screen.getByRole("button", { name: "Save deal" }));
    expect(lastFormData(jest.mocked(createDealAction))).toMatchObject({ confirmLargeDiscount: "on", salePrice: "0.50" });
  });

  it("edits a deal with its values, and warns that a change sends a live deal back to review", async () => {
    const user = userEvent.setup();
    jest.mocked(updateDealAction).mockResolvedValue({ status: "success", message: "Deal saved. It is waiting for a reviewer." });
    render(<DealForm deal={adminDeal} product={product} retailers={retailers} stores={stores} countries={[adminCanada]} canReview={false} />);
    expect(screen.getByRole("textbox", { name: /^Sale price/ })).toHaveValue("3.99");
    expect(screen.getByRole("textbox", { name: /^Regular price/ })).toHaveValue("5.49");
    expect(screen.getByRole("combobox", { name: "Store" })).toHaveValue(adminDeal.store!.id);
    expect(screen.getByText(/Saving sends this deal back to the review queue/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(lastFormData(jest.mocked(updateDealAction))).toMatchObject({ dealId: adminDeal.id, salePrice: "3.99", title: "Weekly flyer special" });
    expect(await screen.findByRole("status")).toHaveTextContent("Deal saved.");
  });
});

describe("DealReviewActions", () => {
  it("offers the decisions the status allows; rejecting needs a reason", async () => {
    const user = userEvent.setup();
    jest.mocked(dealReviewAction).mockResolvedValue({ status: "success", message: "Deal rejected. It will not be published." });
    render(<DealReviewActions deal={adminDeal} canReview canWrite />);
    for (const name of ["Verify price", "Mark as unverified", "End now", "Reject"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    // Published deals are never deleted (they are ended instead).
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("textbox", { name: "Reason" })).toBeRequired();
    await user.type(within(dialog).getByRole("textbox", { name: "Reason" }), "The flyer shows a different size");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(lastFormData(jest.mocked(dealReviewAction))).toEqual({ dealId: adminDeal.id, action: "reject", note: "The flyer shows a different size" });
    expect(await screen.findByRole("status")).toHaveTextContent("Deal rejected.");
  });

  it("lets staff without review rights delete only a deal that was never published", () => {
    const pending = { ...adminDeal, status: "pending_review" as const, availableActions: ["approve" as const, "reject" as const, "expire" as const], publishedAt: null };
    render(<DealReviewActions deal={pending} canReview={false} canWrite />);
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(deleteDealAction).not.toHaveBeenCalled();
  });
});
