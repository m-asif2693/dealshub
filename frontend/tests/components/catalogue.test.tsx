import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ActivityList } from "@/components/admin/activity-list";
import { CatalogueImageForm } from "@/components/admin/catalogue-image-form";
import { CategoryForm } from "@/components/admin/category-form";
import { MatchCandidateList } from "@/components/admin/match-candidates";
import { ProductForm } from "@/components/admin/product-form";
import { CategoryCard } from "@/components/catalogue/category-card";
import { ProductCard } from "@/components/catalogue/product-card";
import { createCategoryAction } from "@/features/admin/category-actions";
import { createProductAction, updateProductAction } from "@/features/admin/product-actions";
import type { AuditLogEntry } from "@/types/admin";
import { adminProduct, alternativeCandidate, bakeryNode, dairyNode, duplicateCandidate, productSummary } from "../fixtures/catalogue";

jest.mock("@/features/admin/category-actions", () => ({ createCategoryAction: jest.fn(), updateCategoryAction: jest.fn() }));
jest.mock("@/features/admin/product-actions", () => ({ createProductAction: jest.fn(), updateProductAction: jest.fn() }));

const countries = [
  { code: "CA", name: "Canada", enabled: true },
  { code: "US", name: "United States", enabled: false },
];

function lastFormData(mock: jest.Mock): FormData {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("The action was not called");
  return call[1] as FormData;
}

describe("CategoryForm", () => {
  it("previews the URL name, shows the chosen icon and sends the fields", async () => {
    const user = userEvent.setup();
    jest.mocked(createCategoryAction).mockResolvedValue({ status: "idle" });
    render(<CategoryForm parents={[{ id: dairyNode.id, name: "Dairy & Eggs", countryCode: null }]} countries={[{ code: "CA", name: "Canada" }]} defaultParentId={dairyNode.id} />);

    await user.type(screen.getByLabelText("Name"), "Milk & Cream");
    expect(screen.getByText(/Leave empty to use “milk-and-cream”/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Parent category/)).toHaveValue(dairyNode.id);
    await user.selectOptions(screen.getByLabelText("Icon"), "egg");
    await user.selectOptions(screen.getByLabelText("Available in"), "CA");
    await user.click(screen.getByRole("button", { name: "Create category" }));

    expect(Object.fromEntries(lastFormData(jest.mocked(createCategoryAction)))).toEqual({
      name: "Milk & Cream",
      slug: "",
      parentId: dairyNode.id,
      countryCode: "CA",
      icon: "egg",
      description: "",
      enabled: "on",
    });
  });
});

describe("ProductForm", () => {
  it("previews the URL name and drops the size for products sold by weight", async () => {
    const user = userEvent.setup();
    jest.mocked(createProductAction).mockResolvedValue({ status: "idle" });
    render(<ProductForm categories={[dairyNode, bakeryNode]} countries={countries} brands={["Natrel"]} />);

    await user.type(screen.getByLabelText("Name"), "2% Milk");
    await user.type(screen.getByLabelText(/^Brand/), "Natrel");
    await user.type(screen.getByLabelText("Package size"), "2 L");
    expect(screen.getByText(/Leave empty to use “natrel-2-percent-milk-2-l”/)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Dairy & Eggs › Milk" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Bakery (hidden)" })).toBeInTheDocument();

    await user.click(screen.getByLabelText("By weight (priced per kg or lb)"));
    expect(screen.queryByLabelText("Package size")).not.toBeInTheDocument();
    expect(screen.getByText("Prices for this product will be per kilogram or pound.")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Category"), "64b7f0c2a1b2c3d4e5f6c002");
    await user.click(screen.getByRole("button", { name: "Create product" }));
    const formData = lastFormData(jest.mocked(createProductAction));
    expect(formData.get("soldBy")).toBe("weight");
    expect(formData.get("size")).toBeNull();
    expect(formData.getAll("countryCodes")).toEqual(["CA"]);
    expect(formData.get("categoryId")).toBe("64b7f0c2a1b2c3d4e5f6c002");
  });

  it("shows possible duplicates and sends the ones the admin ticked as different", async () => {
    const user = userEvent.setup();
    jest.mocked(createProductAction).mockResolvedValueOnce({
      status: "error",
      message: "This product looks like one already in the catalogue. Check the products below before saving.",
      duplicates: [duplicateCandidate],
    });
    render(<ProductForm categories={[dairyNode]} countries={countries} brands={[]} defaultCategoryId={dairyNode.id} />);

    await user.type(screen.getByLabelText("Name"), "2 % Milk");
    await user.type(screen.getByLabelText("Package size"), "2000 mL");
    await user.click(screen.getByRole("button", { name: "Create product" }));

    const panel = await screen.findByRole("region", { name: "Possible duplicates" });
    expect(within(panel).getByRole("link", { name: "Natrel Milk 2%" })).toHaveAttribute("href", duplicateCandidate.product.adminPath);
    expect(within(panel).getByText("Same product")).toBeInTheDocument();
    expect(within(panel).getByText("95% match")).toBeInTheDocument();
    // What the admin typed is kept.
    expect(screen.getByLabelText("Name")).toHaveValue("2 % Milk");

    jest.mocked(createProductAction).mockResolvedValueOnce({ status: "idle" });
    await user.click(within(panel).getByLabelText("I checked: the new product is different from this one"));
    await user.click(screen.getByRole("button", { name: "Create product" }));
    expect(lastFormData(jest.mocked(createProductAction)).getAll("distinctFrom")).toEqual([duplicateCandidate.product.id]);
  });

  it("edits an existing product with its attributes and barcodes prefilled", async () => {
    const user = userEvent.setup();
    jest.mocked(updateProductAction).mockResolvedValue({ status: "success", message: "Product saved." });
    render(<ProductForm product={adminProduct} categories={[dairyNode]} countries={countries} brands={[]} />);

    expect(screen.getByLabelText(/^Attributes/)).toHaveValue("fat: 2%");
    expect(screen.getByLabelText(/^Barcodes/)).toHaveValue("036000291452");
    expect(screen.getByLabelText("Category")).toHaveValue("64b7f0c2a1b2c3d4e5f6c002");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Product saved.");
    expect(lastFormData(jest.mocked(updateProductAction)).get("productId")).toBe(adminProduct.id);
  });
});

describe("MatchCandidateList", () => {
  it("explains each verdict with what agrees and what rules a match out", () => {
    render(<MatchCandidateList candidates={[duplicateCandidate, alternativeCandidate]} />);
    expect(screen.getByText("Similar alternative")).toBeInTheDocument();
    expect(screen.getAllByRole("list", { name: "Agrees" })[0]).toHaveTextContent("Same size (2 L)");
    expect(screen.getByRole("list", { name: "Rules out a match" })).toHaveTextContent('Organic: only "Natrel Organic 2% Milk"');
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});

describe("CatalogueImageForm", () => {
  it("asks why the image may be displayed and shows the API's field errors", async () => {
    const user = userEvent.setup();
    const action = jest.fn().mockResolvedValue({ status: "error", message: "Please correct the highlighted fields.", fieldErrors: { permissionConfirmed: "Confirm that DealsHub has permission to display this image" } });
    render(<CatalogueImageForm action={action} fields={{ productId: adminProduct.id }} hasImage={false} idPrefix="test-image" />);

    await user.upload(screen.getByLabelText("Image"), new File([new Uint8Array([137, 80, 78, 71])], "pack.png", { type: "image/png" }));
    await user.selectOptions(screen.getByLabelText("Why may DealsHub display this image?"), "manufacturer_provided");
    // jsdom treats a required file input as empty even after user.upload (browsers do not), so
    // its constraint validation would block a click on the submit button.
    fireEvent.submit(screen.getByRole("button", { name: "Upload image" }).closest("form")!);

    expect(await screen.findByText("Confirm that DealsHub has permission to display this image")).toBeInTheDocument();
    const formData = action.mock.calls[0]![1] as FormData;
    expect(formData.get("productId")).toBe(adminProduct.id);
    expect(formData.get("permissionBasis")).toBe("manufacturer_provided");
    expect(formData.get("permissionConfirmed")).toBeNull();
  });
});

describe("public catalogue cards", () => {
  it("shows a product without inventing a photo or a price", () => {
    render(<ProductCard product={productSummary} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", productSummary.path);
    expect(link).toHaveTextContent("Natrel");
    expect(link).toHaveTextContent("2% Milk");
    expect(link).toHaveTextContent("2 L");
    expect(screen.getByRole("img", { name: "Natrel 2% Milk: no photo yet" })).toBeInTheDocument();
    expect(link).not.toHaveTextContent("$");
  });

  it("shows a category with its product count", () => {
    render(<CategoryCard category={{ ...productSummary.category, description: null, productCount: 1 }} />);
    expect(screen.getByRole("link")).toHaveTextContent("Dairy & Eggs1 product");
  });
});

describe("ActivityList for catalogue changes", () => {
  const base: Omit<AuditLogEntry, "id" | "action" | "entityType" | "entityId"> = {
    actor: { id: "u1", name: "Ada Admin", email: "ada@example.test", role: "admin", label: null },
    previousValue: null,
    newValue: { name: "Natrel 2% Milk" },
    requestId: null,
    createdAt: "2026-11-25T15:00:00.000Z",
  };

  it("links products and reviews, but not deleted records", () => {
    render(
      <ActivityList
        entries={[
          { ...base, id: "a1", action: "product.merged", entityType: "product", entityId: "64b7f0c2a1b2c3d4e5f6d002" },
          { ...base, id: "a2", action: "match_review.resolved", entityType: "match_review", entityId: "64b7f0c2a1b2c3d4e5f6e001", newValue: { name: "A / B" } },
          { ...base, id: "a3", action: "category.deleted", entityType: "category", entityId: "64b7f0c2a1b2c3d4e5f6c009", newValue: null, previousValue: { name: "Seasonal" } },
        ]}
      />,
    );
    expect(screen.getByText(/merged duplicate product/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "“Natrel 2% Milk”" })).toHaveAttribute("href", "/admin/products/64b7f0c2a1b2c3d4e5f6d002");
    expect(screen.getByRole("link", { name: "“A / B”" })).toHaveAttribute("href", "/admin/matching/64b7f0c2a1b2c3d4e5f6e001");
    expect(screen.queryByRole("link", { name: "“Seasonal”" })).not.toBeInTheDocument();
  });
});
