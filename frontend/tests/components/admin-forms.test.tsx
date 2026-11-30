import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { RetailerForm } from "@/components/admin/retailer-form";
import { StoreForm } from "@/components/admin/store-form";
import { LoginForm } from "@/components/auth/login-form";
import { createRetailerAction, updateRetailerAction } from "@/features/admin/retailer-actions";
import { createStoreAction } from "@/features/admin/store-actions";
import { loginAction } from "@/features/auth/actions";
import { adminCanada, adminRetailer, adminStore, adminUnitedStates, retailerOptions } from "../fixtures/admin";

jest.mock("@/features/admin/retailer-actions", () => ({
  createRetailerAction: jest.fn(),
  updateRetailerAction: jest.fn(),
  uploadRetailerLogoAction: jest.fn(),
}));
jest.mock("@/features/admin/store-actions", () => ({ createStoreAction: jest.fn(), updateStoreAction: jest.fn() }));
jest.mock("@/features/auth/actions", () => ({ loginAction: jest.fn() }));

const countries = [
  { code: "CA", name: "Canada", enabled: true },
  { code: "US", name: "United States", enabled: false },
];

function lastFormData(mock: jest.Mock): FormData {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error("The action was not called");
  return call[1] as FormData;
}

describe("LoginForm", () => {
  it("submits the credentials with the destination and shows the API's answer", async () => {
    const user = userEvent.setup();
    jest.mocked(loginAction).mockResolvedValue({ status: "error", message: "Email or password is incorrect.", email: "admin@example.test" });
    render(<LoginForm next="/admin/stores" />);

    await user.type(screen.getByLabelText("Email"), "admin@example.test");
    await user.type(screen.getByLabelText("Password"), "wrong-password-here");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
    const formData = lastFormData(jest.mocked(loginAction));
    expect(Object.fromEntries(formData)).toEqual({ next: "/admin/stores", email: "admin@example.test", password: "wrong-password-here" });
    expect(screen.getByLabelText("Email")).toHaveValue("admin@example.test");
  });
});

describe("RetailerForm", () => {
  it("previews the generated URL name and sends the form fields", async () => {
    const user = userEvent.setup();
    jest.mocked(createRetailerAction).mockResolvedValue({ status: "idle" });
    render(<RetailerForm countries={countries} />);

    await user.type(screen.getByLabelText("Name"), "Fresh & Co's Market");
    expect(screen.getByText(/Leave empty to use “fresh-and-co-s-market”/)).toBeInTheDocument();
    expect(screen.getByLabelText("Country")).toHaveValue("CA");
    expect(screen.getByRole("option", { name: "United States (not launched yet)" })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Website/), "https://www.example.com");
    await user.click(screen.getByLabelText("Show on the website"));
    await user.click(screen.getByRole("button", { name: "Create retailer" }));

    await waitFor(() => expect(createRetailerAction).toHaveBeenCalled());
    const formData = lastFormData(jest.mocked(createRetailerAction));
    expect(formData.get("name")).toBe("Fresh & Co's Market");
    expect(formData.get("countryCode")).toBe("CA");
    expect(formData.get("integrationStatus")).toBe("not_started");
    expect(formData.get("enabled")).toBe("on");
  });

  it("shows field errors from the API and keeps what was typed", async () => {
    const user = userEvent.setup();
    jest.mocked(createRetailerAction).mockResolvedValue({
      status: "error",
      message: "Please correct the highlighted fields.",
      fieldErrors: { slug: 'Another retailer in Canada already uses the URL name "corner"' },
    });
    render(<RetailerForm countries={countries} />);
    await user.type(screen.getByLabelText("Name"), "Corner");
    await user.click(screen.getByRole("button", { name: "Create retailer" }));

    expect(await screen.findByText(/already uses the URL name/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^URL name/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Name")).toHaveValue("Corner");
  });

  it("locks the country while the retailer has stores and never offers system-only statuses", () => {
    jest.mocked(updateRetailerAction).mockResolvedValue({ status: "idle" });
    const { container } = render(<RetailerForm retailer={adminRetailer} countries={countries} />);
    expect(screen.getByLabelText("Country")).toBeDisabled();
    expect(container.querySelector('input[type="hidden"][name="countryCode"]')).toHaveValue("CA");
    expect(screen.queryByRole("option", { name: "Integrated" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Integration status")).toHaveValue("evaluating");
  });

  it("shows approved/integrated statuses as read-only", () => {
    render(<RetailerForm retailer={{ ...adminRetailer, integrationStatus: "integrated" }} countries={countries} />);
    expect(screen.getByText("(set by the system)")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Integration status" })).not.toBeInTheDocument();
  });
});

describe("StoreForm", () => {
  it("offers only cities in the chosen retailer's country and labels postal codes per country", async () => {
    const user = userEvent.setup();
    render(<StoreForm retailers={retailerOptions} locations={[adminCanada, adminUnitedStates]} />);

    expect(screen.getByLabelText("City")).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Retailer"), "64b7f0c2a1b2c3d4e5f6a002");
    expect(screen.getByLabelText("City")).toHaveValue("64b7f0c2a1b2c3d4e5f60002");
    expect(screen.getByRole("option", { name: "New York City (not live yet)" })).toBeInTheDocument();
    expect(screen.getByLabelText("ZIP code")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Retailer"), "64b7f0c2a1b2c3d4e5f6a001");
    expect(screen.getByLabelText("City")).toHaveValue("64b7f0c2a1b2c3d4e5f60001");
    expect(screen.getByLabelText("Postal code")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Retired Grocer/ })).toBeDisabled();
  });

  it("pre-fills an existing store, including 24-hour days and closed days", () => {
    render(<StoreForm store={adminStore} retailers={retailerOptions} locations={[adminCanada]} />);
    expect(screen.getByLabelText("Street address")).toHaveValue("100 King St W");
    expect(screen.getByLabelText("Monday opens")).toHaveValue("08:00");
    expect(screen.getByLabelText("Saturday closes")).toHaveValue("00:00");
    const tuesday = screen.getByText("Tuesday").parentElement!;
    expect(within(tuesday).getByLabelText("Closed")).toBeChecked();
    expect(screen.getByLabelText("Tuesday opens")).toBeDisabled();
    expect(screen.getByLabelText(/I verified these hours/)).toBeChecked();
    // Same time zone as the city: the field stays empty (= follow the city).
    expect(screen.getByLabelText(/^Time zone/)).toHaveValue("");
  });

  it("submits the form and shows the API's field errors", async () => {
    const user = userEvent.setup();
    jest.mocked(createStoreAction).mockResolvedValue({
      status: "error",
      message: "Please correct the highlighted fields.",
      fieldErrors: { postalCode: "K1A 0B1 is not a postal code in Toronto" },
    });
    render(<StoreForm retailers={retailerOptions} locations={[adminCanada]} defaultRetailerId="64b7f0c2a1b2c3d4e5f6a001" />);

    await user.type(screen.getByLabelText("Store name"), "Corner Grocer Queen West");
    await user.type(screen.getByLabelText("Street address"), "500 Queen St W");
    await user.type(screen.getByLabelText("Postal code"), "K1A 0B1");
    await user.type(screen.getByLabelText("Monday opens"), "0800");
    await user.type(screen.getByLabelText("Monday closes"), "2200");
    await user.click(screen.getByRole("button", { name: "Create store" }));

    expect(await screen.findByText("K1A 0B1 is not a postal code in Toronto")).toBeInTheDocument();
    const formData = lastFormData(jest.mocked(createStoreAction));
    expect(formData.get("retailerId")).toBe("64b7f0c2a1b2c3d4e5f6a001");
    expect(formData.get("cityId")).toBe("64b7f0c2a1b2c3d4e5f60001");
    expect(formData.get("hours.monday.opens")).toBe("08:00");
    expect(formData.get("hoursVerified")).toBeNull();
    expect(screen.getByLabelText("Street address")).toHaveValue("500 Queen St W");
  });
});

describe("ConfirmAction", () => {
  it("asks before running the action, sends the hidden fields and closes on success", async () => {
    const user = userEvent.setup();
    const action = jest.fn().mockResolvedValue({ status: "success", message: "Store archived." });
    render(
      <ConfirmAction
        action={action}
        fields={{ storeId: "abc" }}
        triggerLabel="Archive store"
        title="Archive this store?"
        description="It will be hidden."
        confirmLabel="Archive"
        destructive
      />,
    );

    await user.click(screen.getByRole("button", { name: "Archive store" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Archive this store?")).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(Object.fromEntries(action.mock.calls[0][1] as FormData)).toEqual({ storeId: "abc" });
    // The dialog closes as soon as the action succeeds; the message is committed right after.
    expect(await screen.findByRole("status")).toHaveTextContent("Store archived.");
  });

  it("keeps the dialog open and shows the error when the action fails", async () => {
    const user = userEvent.setup();
    const action = jest.fn().mockResolvedValue({ status: "error", message: "This retailer has 2 stores and cannot be deleted." });
    render(
      <ConfirmAction action={action} fields={{}} triggerLabel="Delete" title="Delete?" description="Gone for good." confirmLabel="Delete now" destructive />,
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Delete now" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("cannot be deleted");
  });

  it("cancelling does nothing", async () => {
    const user = userEvent.setup();
    const action = jest.fn();
    render(<ConfirmAction action={action} fields={{}} triggerLabel="Archive" title="Archive?" description="x" confirmLabel="Yes" />);
    await user.click(screen.getByRole("button", { name: "Archive" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(action).not.toHaveBeenCalled();
  });
});
