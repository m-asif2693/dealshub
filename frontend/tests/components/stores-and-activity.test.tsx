import { render, screen, within } from "@testing-library/react";
import { ActivityList } from "@/components/admin/activity-list";
import { OpeningHoursTable } from "@/components/stores/opening-hours";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { StoreCard } from "@/components/stores/store-card";
import type { AuditLogEntry } from "@/types/admin";
import type { Store } from "@/types/store";

const store: Store = {
  id: "s1",
  slug: "corner-grocer-king-west",
  name: "Corner Grocer King West",
  path: "/ca/ontario/toronto/stores/corner-grocer-king-west",
  retailer: { id: "r1", slug: "corner-grocer", name: "Corner Grocer", logoUrl: null, websiteUrl: null, officialFlyerUrl: null },
  address: {
    line1: "100 King St W",
    line2: null,
    postalCode: "M5X 1A9",
    city: "Toronto",
    regionCode: "ON",
    countryCode: "CA",
    formatted: "100 King St W, Toronto, ON M5X 1A9",
  },
  coordinates: null,
  timezone: "America/Toronto",
  hours: null,
  phone: { e164: "+14165550123", display: "(416) 555-0123" },
  websiteUrl: null,
};

describe("StoreCard", () => {
  it("links to the store page and says when hours are not verified", () => {
    render(<StoreCard store={store} />);
    expect(screen.getByRole("link", { name: "Corner Grocer King West" })).toHaveAttribute("href", store.path);
    expect(screen.getByText("100 King St W, Toronto, ON M5X 1A9")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "(416) 555-0123" })).toHaveAttribute("href", "tel:+14165550123");
    expect(screen.getByText("Hours not verified yet")).toBeInTheDocument();
  });

  it("marks verified hours", () => {
    render(<StoreCard store={{ ...store, hours: { periods: [], verifiedAt: "2026-11-25T10:00:00.000Z" } }} />);
    expect(screen.getByText("Hours verified")).toBeInTheDocument();
  });
});

describe("OpeningHoursTable", () => {
  it("lists every day, marks days without hours as closed and shows the verification date", () => {
    render(
      <OpeningHoursTable
        timezone="America/Toronto"
        hours={{
          verifiedAt: "2026-11-25T15:00:00.000Z",
          periods: [
            { day: "monday", opens: "08:00", closes: "22:00" },
            { day: "friday", opens: "07:00", closes: "01:00" },
            { day: "saturday", opens: "00:00", closes: "24:00" },
          ],
        }}
      />,
    );
    const row = (day: string) => screen.getByRole("rowheader", { name: day }).closest("tr")!;
    expect(within(row("Monday")).getByRole("cell")).toHaveTextContent(/8:00\s?a\.m\. – 10:00\s?p\.m\./);
    expect(within(row("Friday")).getByRole("cell")).toHaveTextContent(/7:00\s?a\.m\. – 1:00\s?a\.m\./);
    expect(within(row("Saturday")).getByRole("cell")).toHaveTextContent("Open 24 hours");
    expect(within(row("Sunday")).getByRole("cell")).toHaveTextContent("Closed");
    expect(screen.getByText(/Hours verified on November 25, 2026/)).toBeInTheDocument();
  });
});

describe("RetailerMark", () => {
  it("shows a permitted logo, otherwise a neutral monogram", () => {
    const { rerender } = render(<RetailerMark name="Corner Grocer" logoUrl="/api/v1/media/retailer-logos/x.webp" />);
    expect(screen.getByRole("img", { name: "Corner Grocer logo" })).toHaveAttribute("src", "/api/v1/media/retailer-logos/x.webp");
    rerender(<RetailerMark name="Corner Grocer" logoUrl={null} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("CG")).toBeInTheDocument();
  });
});

describe("ActivityList", () => {
  const base: AuditLogEntry = {
    id: "a1",
    action: "store.updated",
    entityType: "store",
    entityId: "64b7f0c2a1b2c3d4e5f6b001",
    actor: { id: "u1", name: "Ada Admin", email: "ada@example.test", role: "admin", label: null },
    previousValue: { enabled: false, hours: null },
    newValue: { enabled: true, hours: { periods: [] } },
    requestId: "req-1",
    createdAt: "2026-11-25T15:00:00.000Z",
  };

  it("describes changes in plain language with links to the record", () => {
    render(
      <ActivityList
        entries={[
          base,
          {
            ...base,
            id: "a2",
            action: "retailer.deleted",
            entityType: "retailer",
            previousValue: { name: "Old Grocer" },
            newValue: null,
            actor: { id: null, name: null, email: null, role: "system", label: "cli:admin:create" },
          },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Ada Admin updated store #f6b001 (enabled, hours)");
    expect(within(items[0]!).getByRole("link")).toHaveAttribute("href", "/admin/stores/64b7f0c2a1b2c3d4e5f6b001");
    expect(items[1]).toHaveTextContent("System (cli:admin:create) deleted retailer “Old Grocer”");
    expect(within(items[1]!).queryByRole("link")).not.toBeInTheDocument();
  });

  it("has an empty state", () => {
    render(<ActivityList entries={[]} />);
    expect(screen.getByText("No activity recorded yet.")).toBeInTheDocument();
  });
});
