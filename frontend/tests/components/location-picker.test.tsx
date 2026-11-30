import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LocationPicker } from "@/components/location/location-picker";
import { saveLocationAction } from "@/features/location/actions";
import { fetchCities, fetchRegions } from "@/services/client/location-client";
import { canada, ontario, quebec, toronto, unitedStates } from "../fixtures/locations";

jest.mock("@/services/client/location-client", () => ({ fetchRegions: jest.fn(), fetchCities: jest.fn() }));
jest.mock("@/features/location/actions", () => ({ saveLocationAction: jest.fn() }));

const mockFetchRegions = jest.mocked(fetchRegions);
const mockFetchCities = jest.mocked(fetchCities);
const mockSaveLocation = jest.mocked(saveLocationAction);

const torontoSelected = {
  countries: [canada],
  initialCountry: "ca",
  initialRegion: "ontario",
  initialCity: "toronto",
  initialRegions: [ontario],
  initialCities: [toronto],
};

describe("LocationPicker", () => {
  it("loads provinces for the chosen country, then cities for the chosen province", async () => {
    const user = userEvent.setup();
    mockFetchRegions.mockResolvedValue([ontario, quebec]);
    mockFetchCities.mockResolvedValue([toronto]);
    render(<LocationPicker countries={[canada, unitedStates]} />);

    expect(screen.getByLabelText("Province or state")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Show deals" })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText("Country"), "ca");
    expect(mockFetchRegions).toHaveBeenCalledWith("ca");

    // The label follows the selected country's terminology.
    const regionSelect = await screen.findByLabelText("Province or territory");
    await waitFor(() => expect(regionSelect).toBeEnabled());
    expect(screen.getByRole("option", { name: "Quebec" })).toBeInTheDocument();

    await user.selectOptions(regionSelect, "ontario");
    expect(mockFetchCities).toHaveBeenCalledWith("ca", "ontario");

    // A single available city is pre-selected; the visitor still confirms.
    await waitFor(() => expect(screen.getByLabelText("City")).toHaveValue("toronto"));
    expect(screen.getByRole("button", { name: "Show deals" })).toBeEnabled();
  });

  it("pre-selects levels that have exactly one option", async () => {
    const user = userEvent.setup();
    mockFetchRegions.mockResolvedValue([ontario]);
    mockFetchCities.mockResolvedValue([toronto]);
    render(<LocationPicker countries={[canada]} />);

    await user.selectOptions(screen.getByLabelText("Country"), "ca");

    await waitFor(() => expect(screen.getByLabelText("City")).toHaveValue("toronto"));
    expect(screen.getByLabelText("Province or territory")).toHaveValue("ontario");
  });

  it("uses the selected country's postal format and blocks invalid codes before submitting", async () => {
    const user = userEvent.setup();
    render(<LocationPicker {...torontoSelected} />);

    const postal = screen.getByLabelText(/Postal code/);
    expect(postal).toHaveAttribute("placeholder", "M5V 2T6");
    await user.type(postal, "12345");
    await user.click(screen.getByRole("button", { name: "Show deals" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid Canadian postal code");
    expect(postal).toHaveAttribute("aria-invalid", "true");
    expect(mockSaveLocation).not.toHaveBeenCalled();
  });

  it("submits the selection with a normalised postal code", async () => {
    const user = userEvent.setup();
    mockSaveLocation.mockResolvedValue({ status: "idle" });
    render(<LocationPicker {...torontoSelected} />);

    await user.type(screen.getByLabelText(/Postal code/), "m5v2t6");
    await user.click(screen.getByRole("button", { name: "Show deals" }));

    await waitFor(() => expect(mockSaveLocation).toHaveBeenCalledTimes(1));
    const formData = mockSaveLocation.mock.calls[0]![1];
    expect(Object.fromEntries(formData.entries())).toEqual({
      country: "ca",
      region: "ontario",
      city: "toronto",
      postalCode: "M5V 2T6",
    });
  });

  it("shows validation errors returned by the server", async () => {
    const user = userEvent.setup();
    mockSaveLocation.mockResolvedValue({
      status: "error",
      fieldErrors: { postalCode: "L5B 1M2 is not a postal code in Toronto" },
    });
    render(<LocationPicker {...torontoSelected} />);

    await user.type(screen.getByLabelText(/Postal code/), "L5B 1M2");
    await user.click(screen.getByRole("button", { name: "Show deals" }));

    expect(await screen.findByText("L5B 1M2 is not a postal code in Toronto")).toBeInTheDocument();
  });

  it("explains when provinces cannot be loaded", async () => {
    const user = userEvent.setup();
    mockFetchRegions.mockRejectedValue(new Error("network down"));
    render(<LocationPicker countries={[canada, unitedStates]} />);

    await user.selectOptions(screen.getByLabelText("Country"), "ca");

    expect(await screen.findByText(/couldn't load provinces and states/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show deals" })).toBeDisabled();
  });

  it("clears dependent selections when the country changes", async () => {
    const user = userEvent.setup();
    mockFetchRegions.mockResolvedValue([]);
    render(<LocationPicker {...torontoSelected} countries={[canada, unitedStates]} />);

    await user.selectOptions(screen.getByLabelText("Country"), "us");

    expect(screen.getByLabelText("City")).toHaveValue("");
    await waitFor(() => expect(screen.getByLabelText("State")).toHaveValue(""));
    expect(screen.getByLabelText(/ZIP code/)).toHaveAttribute("placeholder", "10001");
  });
});
