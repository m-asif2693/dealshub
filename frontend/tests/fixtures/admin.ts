import type { AdminCountry, AdminRetailer, AdminStore } from "@/types/admin";

export const adminCanada: AdminCountry = {
  id: "c1",
  code: "CA",
  slug: "ca",
  name: "Canada",
  enabled: true,
  currencyCode: "CAD",
  regionLabel: "Province or territory",
  postalCode: { format: "CA_POSTAL_CODE", label: "Postal code", example: "M5V 2T6" },
  regions: [
    {
      id: "r1",
      code: "ON",
      slug: "ontario",
      name: "Ontario",
      enabled: true,
      cities: [
        {
          id: "64b7f0c2a1b2c3d4e5f60001",
          name: "Toronto",
          slug: "toronto",
          code: "CA-ON-TORONTO",
          enabled: true,
          timezone: "America/Toronto",
          coordinates: { latitude: 43.6532, longitude: -79.3832 },
          postalCodePrefixes: ["M"],
        },
      ],
    },
  ],
};

export const adminUnitedStates: AdminCountry = {
  id: "c2",
  code: "US",
  slug: "us",
  name: "United States",
  enabled: false,
  currencyCode: "USD",
  regionLabel: "State",
  postalCode: { format: "US_ZIP_CODE", label: "ZIP code", example: "10001" },
  regions: [
    {
      id: "r2",
      code: "NY",
      slug: "new-york",
      name: "New York",
      enabled: false,
      cities: [
        {
          id: "64b7f0c2a1b2c3d4e5f60002",
          name: "New York City",
          slug: "new-york-city",
          code: "US-NY-NEW-YORK-CITY",
          enabled: false,
          timezone: "America/New_York",
          coordinates: null,
          postalCodePrefixes: [],
        },
      ],
    },
  ],
};

export const retailerOptions = [
  { id: "64b7f0c2a1b2c3d4e5f6a001", name: "Corner Grocer", countryCode: "CA", archived: false },
  { id: "64b7f0c2a1b2c3d4e5f6a002", name: "Empire Grocer", countryCode: "US", archived: false },
  { id: "64b7f0c2a1b2c3d4e5f6a003", name: "Retired Grocer", countryCode: "CA", archived: true },
];

export const adminRetailer: AdminRetailer = {
  id: "64b7f0c2a1b2c3d4e5f6a001",
  slug: "corner-grocer",
  name: "Corner Grocer",
  description: null,
  websiteUrl: "https://www.example.com/",
  officialFlyerUrl: null,
  country: { id: "c1", code: "CA", name: "Canada", enabled: true },
  currencyCode: "CAD",
  logo: null,
  integrationStatus: "evaluating",
  integrationNotes: "Asked for API access",
  enabled: true,
  archived: false,
  archivedAt: null,
  storeCount: 2,
  createdAt: "2026-11-25T10:00:00.000Z",
  updatedAt: "2026-11-25T11:00:00.000Z",
};

export const adminStore: AdminStore = {
  id: "64b7f0c2a1b2c3d4e5f6b001",
  slug: "corner-grocer-king-west",
  name: "Corner Grocer King West",
  retailer: { id: adminRetailer.id, slug: adminRetailer.slug, name: adminRetailer.name, enabled: true, archived: false },
  country: { id: "c1", code: "CA", name: "Canada" },
  region: { id: "r1", code: "ON", name: "Ontario" },
  city: { id: "64b7f0c2a1b2c3d4e5f60001", slug: "toronto", name: "Toronto", enabled: true },
  address: { line1: "100 King St W", line2: null, postalCode: "M5X 1A9" },
  coordinates: { latitude: 43.6489, longitude: -79.3817 },
  timezone: "America/Toronto",
  hours: {
    periods: [
      { day: "monday", opens: "08:00", closes: "22:00" },
      { day: "saturday", opens: "00:00", closes: "24:00" },
    ],
    verified: true,
    verifiedAt: "2026-11-25T10:00:00.000Z",
  },
  phone: "+14165550123",
  websiteUrl: null,
  externalStoreId: "1234",
  enabled: true,
  archived: false,
  archivedAt: null,
  publiclyVisible: true,
  publicPath: "/ca/ontario/toronto/stores/corner-grocer-king-west",
  createdAt: "2026-11-25T10:00:00.000Z",
  updatedAt: "2026-11-25T11:00:00.000Z",
};
