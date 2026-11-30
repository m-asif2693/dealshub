import type { AdminCategoryNode, AdminProduct, MatchCandidate } from "@/types/admin";
import type { ProductSummary } from "@/types/catalogue";

const timestamps = { createdAt: "2026-11-20T15:00:00.000Z", updatedAt: "2026-11-24T15:00:00.000Z" };

export const dairyNode: AdminCategoryNode = {
  id: "64b7f0c2a1b2c3d4e5f6c001",
  slug: "dairy-and-eggs",
  name: "Dairy & Eggs",
  description: null,
  parent: null,
  country: null,
  icon: "milk",
  image: null,
  sortOrder: 20,
  enabled: true,
  effectiveEnabled: true,
  productCount: 1,
  childCount: 1,
  ...timestamps,
  children: [
    {
      id: "64b7f0c2a1b2c3d4e5f6c002",
      slug: "milk",
      name: "Milk",
      description: null,
      parent: { id: "64b7f0c2a1b2c3d4e5f6c001", name: "Dairy & Eggs", slug: "dairy-and-eggs", enabled: true },
      country: null,
      icon: "milk",
      image: null,
      sortOrder: 10,
      enabled: true,
      effectiveEnabled: true,
      productCount: 1,
      childCount: 0,
      ...timestamps,
    },
  ],
};

export const bakeryNode: AdminCategoryNode = {
  ...dairyNode,
  id: "64b7f0c2a1b2c3d4e5f6c003",
  slug: "bakery",
  name: "Bakery",
  icon: "croissant",
  productCount: 0,
  childCount: 0,
  enabled: false,
  effectiveEnabled: false,
  children: [],
};

export const adminProduct: AdminProduct = {
  id: "64b7f0c2a1b2c3d4e5f6d001",
  slug: "natrel-2-percent-milk-2-l",
  name: "2% Milk",
  brand: "Natrel",
  displayName: "Natrel 2% Milk",
  description: null,
  category: { id: dairyNode.id, name: "Dairy & Eggs", slug: "dairy-and-eggs", enabled: true },
  subcategory: { id: "64b7f0c2a1b2c3d4e5f6c002", name: "Milk", slug: "milk", enabled: true },
  soldBy: "package",
  size: { display: "2 L", packCount: 1, quantity: 2, unit: "l", unitLabel: "L", net: { value: 2000, unit: "ml", display: "2 L" } },
  barcodes: [{ code: "036000291452", format: "UPC-A", gtin: "00036000291452" }],
  attributes: { fat: "2%" },
  countryCodes: ["CA"],
  image: null,
  identity: { brandKey: "natrel", tokens: ["2%", "milk"], flags: ["pct:2"] },
  enabled: true,
  archived: false,
  archivedAt: null,
  merged: null,
  mergedFromCount: 0,
  pendingReviewCount: 0,
  publiclyVisible: true,
  hiddenReasons: [],
  publicPath: "/ca/ontario/toronto/products/natrel-2-percent-milk-2-l",
  ...timestamps,
};

export const duplicateCandidate: MatchCandidate = {
  product: {
    id: "64b7f0c2a1b2c3d4e5f6d002",
    displayName: "Natrel Milk 2%",
    slug: "natrel-milk-2-percent-2-l",
    brand: "Natrel",
    size: "2 L",
    barcodes: [],
    archived: false,
    adminPath: "/admin/products/64b7f0c2a1b2c3d4e5f6d002",
  },
  verdict: "exact",
  method: "normalized_identity",
  score: 0.95,
  reasons: ["Same brand (Natrel)", "Same size (2 L)", "Same name after normalisation"],
  differences: [],
  conflicts: [],
};

export const alternativeCandidate: MatchCandidate = {
  ...duplicateCandidate,
  product: { ...duplicateCandidate.product, id: "64b7f0c2a1b2c3d4e5f6d003", displayName: "Natrel Organic 2% Milk", adminPath: "/admin/products/64b7f0c2a1b2c3d4e5f6d003" },
  verdict: "alternative",
  method: "similarity",
  score: 0.8,
  reasons: ["Same brand (Natrel)"],
  conflicts: ['Organic: only "Natrel Organic 2% Milk"'],
};

export const productSummary: ProductSummary = {
  id: adminProduct.id,
  slug: adminProduct.slug,
  path: "/ca/ontario/toronto/products/natrel-2-percent-milk-2-l",
  name: "2% Milk",
  brand: "Natrel",
  displayName: "Natrel 2% Milk",
  soldBy: "package",
  size: { display: "2 L" },
  image: null,
  category: { id: dairyNode.id, slug: "dairy-and-eggs", name: "Dairy & Eggs", path: "/ca/ontario/toronto/categories/dairy-and-eggs", icon: "milk", image: null },
  subcategory: { id: "64b7f0c2a1b2c3d4e5f6c002", slug: "milk", name: "Milk", path: "/ca/ontario/toronto/categories/milk", icon: "milk", image: null },
};
