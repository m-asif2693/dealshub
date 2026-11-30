import { type APIRequestContext, type APIResponse, expect, type Page, request, test, type TestInfo } from "@playwright/test";
import { E2E_ADMIN, E2E_REVIEWER, E2E_STAFF_PASSWORD } from "./support/accounts";

/**
 * Phase 6 journey: an admin records a retailer's weekly flyer whose source a super admin approved
 * for publishing, adds a page image, takes an offer from it (a deal for a catalogue product, linked
 * to the flyer page) and publishes the flyer; a data reviewer approves the deal; the city's flyer
 * page, the flyer page (with its viewer and its deal) and the store page show it; withdrawing the
 * flyer removes it from the website. A second journey checks that a flyer without a permitting
 * source never gets pages: shoppers are sent to the original.
 *
 * The retailer, store, product and source are created through the API (their screens are covered by
 * earlier journeys). The flyer itself goes through the admin UI. Names are unique per run.
 */

const API_BASE = `http://localhost:${process.env.E2E_API_PORT ?? 4100}/api/v1/`;
const TORONTO = "/ca/ontario/toronto";
/** A valid 1×1 PNG: the API decodes and re-encodes it like any page image. */
const PAGE_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

function runId(testInfo: TestInfo): string {
  return `${Date.now().toString(36)}${testInfo.project.name.startsWith("mobile") ? "m" : "d"}`;
}

function torontoDate(days: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(Date.now() + days * 86_400_000),
  );
}

async function signIn(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(E2E_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function adminApi(): Promise<APIRequestContext> {
  const anonymous = await request.newContext({ baseURL: API_BASE });
  const login = await anonymous.post("auth/login", { data: { email: E2E_ADMIN.email, password: E2E_STAFF_PASSWORD } });
  expect(login.ok(), await login.text()).toBeTruthy();
  const token: string = (await login.json()).data.session.accessToken;
  await anonymous.dispose();
  return request.newContext({ baseURL: API_BASE, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
}

async function ok<T>(response: APIResponse, status = 201): Promise<T> {
  expect(response.status(), await response.text()).toBe(status);
  return (await response.json()).data as T;
}

/** A Toronto retailer with a store and a product, and (optionally) an approved source for its flyers. */
async function prepare(run: string, withSource: boolean) {
  const api = await adminApi();
  const countries: { code: string; regions: { slug: string; cities: { id: string; slug: string }[] }[] }[] = (await (await api.get("admin/locations")).json()).data;
  const toronto = countries.find((country) => country.code === "CA")!.regions.find((region) => region.slug === "ontario")!.cities.find((city) => city.slug === "toronto")!;
  const tree: { id: string; slug: string }[] = (await (await api.get("admin/categories")).json()).data;
  const dairy = tree.find((category) => category.slug === "dairy-and-eggs")!;
  const retailer = await ok<{ id: string; slug: string; name: string }>(
    await api.post("admin/retailers", { data: { name: `E2E Flyer Grocer ${run}`, countryCode: "CA", websiteUrl: "https://www.example.com", enabled: true } }),
  );
  const store = await ok<{ id: string; slug: string; name: string }>(
    await api.post("admin/stores", {
      data: { retailerId: retailer.id, cityId: toronto.id, name: `E2E Flyer Grocer ${run} Annex`, address: { line1: "2 Example St", postalCode: "M5V 2T6" }, enabled: true },
    }),
  );
  const brand = `E2E Creamery ${run}`;
  const product = await ok<{ id: string; slug: string; displayName: string }>(
    await api.post("admin/products", { data: { name: "Skyr", brand, categoryId: dairy.id, soldBy: "package", size: "500 g", countryCodes: ["CA"], enabled: true } }),
  );
  let source: { id: string; name: string } | null = null;
  if (withSource) {
    source = await ok<{ id: string; name: string }>(
      await api.post("admin/sources", { data: { name: `Flyers supplied by E2E Flyer Grocer ${run}`, retailerId: retailer.id, collectionMethod: "manual" } }),
    );
    await ok(
      await api.post(`admin/sources/${source.id}/permission`, {
        data: {
          status: "approved",
          automatedCollectionAllowed: false,
          redistributionAllowed: true,
          termsReviewedAt: torontoDate(-1),
          evidence: "E2E test: the retailer supplies its flyer images for DealsHub.",
        },
      }),
      200,
    );
  }
  return { api, toronto, retailer, store, product, brand, source };
}

test.describe("Weekly flyers", () => {
  test("an admin records a flyer with a page and an offer, publishes it, and shoppers find it; withdrawing removes it", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const { api, retailer, store, product, brand, source } = await prepare(run, true);
    await api.dispose();
    const title = `Weekly flyer ${run}`;

    // 1. An admin records the flyer as a draft.
    await page.goto("/login?next=/admin/flyers");
    await signIn(page, E2E_ADMIN.email);
    await expect(page.getByRole("heading", { level: 1, name: "Flyers" })).toBeVisible();
    await page.getByRole("link", { name: "Add flyer" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Add flyer" })).toBeVisible();
    await page.getByRole("combobox", { name: "Retailer" }).selectOption(retailer.id);
    await page.getByRole("textbox", { name: /^Title/ }).fill(title);
    await page.getByRole("textbox", { name: /^Link to the original flyer/ }).fill("https://www.example.com/e2e-weekly-flyer");
    await page.getByRole("combobox", { name: "City" }).selectOption({ label: "Toronto, Ontario" });
    await page.getByLabel(/^First day/).fill(torontoDate(-1));
    await page.getByLabel(/^Last day/).fill(torontoDate(5));
    await page.getByRole("combobox", { name: /^Source/ }).selectOption(source!.id);
    await expect(page.getByText("This source's approved permission allows showing the flyer pages.")).toBeVisible();
    await page.getByRole("button", { name: "Save as draft" }).click();
    await expect(page).toHaveURL(/\/admin\/flyers\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByText("Flyer saved as a draft.")).toBeVisible();
    const flyerAdminPath = new URL(page.url()).pathname;

    // 2. A page image (permitted by the source).
    await page.getByLabel(/^Page 1/).setInputFiles({ name: "page-1.png", mimeType: "image/png", buffer: PAGE_PNG });
    await page.getByRole("button", { name: "Add page" }).click();
    await expect(page.getByText("Page added.")).toBeVisible();
    await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();

    // 3. An offer taken from the flyer: the deal form starts with the flyer's place, dates and link.
    await page.getByRole("link", { name: "Add an offer from this flyer" }).click();
    await expect(page.getByText("From the flyer").filter({ visible: true })).toBeVisible();
    await page.getByRole("textbox", { name: "Find the product (name, brand or barcode)" }).fill(brand);
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name: `Add a deal for ${product.displayName}` }).click();
    await expect(page.getByRole("combobox", { name: "The price applies to" })).toHaveValue("city");
    await expect(page.getByRole("textbox", { name: /^Link to the offer/ })).toHaveValue("https://www.example.com/e2e-weekly-flyer");
    await page.getByRole("textbox", { name: /^Sale price/ }).fill("4.49");
    await page.getByRole("textbox", { name: /^Regular price/ }).fill("5.99");
    await page.getByRole("spinbutton", { name: /^Page in/ }).fill("1");
    await page.getByRole("button", { name: "Save deal" }).click();
    await expect(page).toHaveURL(/\/admin\/deals\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByText(/From the flyer/).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("link", { name: title })).toBeVisible();

    // 4. The admin publishes the flyer.
    await page.goto(flyerAdminPath);
    await expect(page.getByRole("cell", { name: product.displayName })).toBeVisible();
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Flyer published.")).toBeVisible();

    // 5. A data reviewer approves the offer.
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login\?signedOut=1$/);
    await page.goto("/login?next=/admin/deals");
    await signIn(page, E2E_REVIEWER.email);
    await page.getByRole("link", { name: product.displayName, exact: true }).click();
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Deal approved. It is live on the website.")).toBeVisible();

    // 6. Shoppers: the city's flyers, the flyer page with its viewer and deal, and the store page.
    await page.goto(TORONTO);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Flyers" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Weekly flyers in Toronto" })).toBeVisible();
    await page.getByRole("combobox", { name: "Retailer" }).selectOption(retailer.slug);
    await page.getByRole("button", { name: "Show flyers" }).click();
    await expect(page).toHaveURL(new RegExp(`/flyers\\?retailer=${retailer.slug}$`));
    const card = page.getByRole("article").filter({ hasText: title });
    await expect(card.getByText(/^Valid /)).toBeVisible();
    await expect(card.getByRole("link", { name: /Original flyer/ })).toHaveAttribute("href", "https://www.example.com/e2e-weekly-flyer");
    await card.getByRole("link", { name: title }).click();

    await expect(page.getByRole("heading", { level: 1, name: `${retailer.name} ${title}` })).toBeVisible();
    await expect(page.getByRole("link", { name: /Open the original flyer/ }).first()).toHaveAttribute("href", "https://www.example.com/e2e-weekly-flyer");
    await expect(page.getByRole("img", { name: `Page 1 of the ${retailer.name} ${title}` })).toBeVisible();
    const deals = page.getByRole("region", { name: "Deals from this flyer" });
    await expect(deals.getByRole("link", { name: /Skyr/ }).first()).toBeVisible();
    const flyerPath = new URL(page.url()).pathname;

    await page.goto(`${TORONTO}/stores/${store.slug}`);
    await expect(page.getByRole("heading", { name: "Flyers for this store" })).toBeVisible();
    await expect(page.getByRole("article").filter({ hasText: title })).toBeVisible();

    // 7. An admin withdraws the flyer: it leaves the website at once.
    await page.goto("/admin");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.goto(`/login?next=${encodeURIComponent(flyerAdminPath)}`);
    await signIn(page, E2E_ADMIN.email);
    await page.getByRole("button", { name: "Withdraw" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("Reason").fill("E2E: replaced by a corrected flyer");
    await dialog.getByRole("button", { name: "Withdraw" }).click();
    await expect(page.getByText(/^Flyer withdrawn\./)).toBeVisible();
    await page.goto(flyerPath);
    await expect(page.getByRole("heading", { name: "This flyer is no longer available" })).toBeVisible();
    await page.goto(`${TORONTO}/flyers?retailer=${retailer.slug}`);
    await expect(page.getByRole("article").filter({ hasText: title })).toHaveCount(0);
  });

  test("a flyer without a permitting source gets no pages: shoppers are sent to the original", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const { api, toronto, retailer } = await prepare(run, false);
    const title = `Linked flyer ${run}`;
    const flyer = await ok<{ id: string; slug: string }>(
      await api.post("admin/flyers", {
        data: { retailerId: retailer.id, scope: "city", cityId: toronto.id, title, flyerUrl: "https://www.example.com/e2e-linked-flyer", startDate: torontoDate(0), expiryDate: torontoDate(6) },
      }),
    );
    await ok(await api.post(`admin/flyers/${flyer.id}/actions`, { data: { action: "publish" } }), 200);
    await api.dispose();

    await page.goto(`/login?next=${encodeURIComponent(`/admin/flyers/${flyer.id}`)}`);
    await signIn(page, E2E_ADMIN.email);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(/The flyer has no source with a permission record/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add page" })).toHaveCount(0);

    await page.goto(`${TORONTO}/flyers/${flyer.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: `${retailer.name} ${title}` })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Read this flyer on the retailer's website" })).toBeVisible();
    await expect(page.locator("main img")).toHaveCount(0);
  });
});
