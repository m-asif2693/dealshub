import { render, screen } from "@testing-library/react";
import { LocationBadge } from "@/components/location/location-badge";
import { torontoContext } from "../fixtures/locations";

describe("LocationBadge", () => {
  it("shows the current city and a way to change it", () => {
    render(<LocationBadge location={torontoContext} />);
    expect(screen.getByText(/Toronto, ON/)).toHaveTextContent("Current location: Toronto, ON");
    expect(screen.getByRole("link", { name: "Change location" })).toHaveAttribute("href", "/location");
  });
});
