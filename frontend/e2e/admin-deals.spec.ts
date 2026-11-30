import { type APIRequestContext, type APIResponse, expect, type Page, request, test, type TestInfo } from "@playwright/test";
import { E2E_ADMIN, E2E_REVIEWER, E2E_STAFF_PASSWORD } from "./support/accounts";

/**
 * Phase 4 journey: an admin enters a deal for a Toronto store, which waits for review and is not
 * public; a data reviewer approves it, and it appears on the product page (offers table and the
 * start of its price history), the city's deals page (with filters), the city home page and in
 * search; the reviewer then ends it and it disappears from every public page.
 *
 * The retailer, store and product are created through the API: their admin screens are covered
 * by the Phase 2 and 3 journeys. The deal itself goes through the admin UI. The E2E database keeps
 * data between runs, so names are unique per run.
 */

const API_BASE = `http://localhost:${process.env.E2E_API_PORT ?? 4100}/api/v1/`;
const TORONTO = "/ca/ontario/toronto";

function runId(testInfo: TestInfo): string {
  return `${Date.now().toString(36)}${testInfo.project.name.startsWith("mobile") ? "m" : "d"}`;
}

/** Toronto's calendar date in `days` days ("2026-12-03"). */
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

async function created<T>(response: APIResponse): Promise<T> {
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).data as T;
}

/** An enabled Toronto retailer with one store, and an enabled product, unique to this run. */
async function prepareCatalogue(run: string) {
  const api = await adminApi();
  const countries: { code: string; regions: { slug: string; cities: { id: string; slug: string }[] }[] }[] = (await (await api.get("admin/locations")).json()).data;
  const toronto = countries
    .find((country) => country.code === "CA")!
    .regions.find((region) => region.slug === "ontario")!
    .cities.find((city) => city.slug === "toronto")!;
  const tree: { id: string; slug: string }[] = (await (await api.get("admin/categories")).json()).data;
  const dairy = tree.find((category) => category.slug === "dairy-and-eggs")!;

  const retailer = await created<{ id: string; slug: string; name: string }>(
    await api.post("admin/retailers", {
      data: { name: `E2E Deal Grocer ${run}`, countryCode: "CA", websiteUrl: "https://www.example.com", enabled: true },
    }),
  );
  const store = await created<{ id: string; slug: string; name: string }>(
    await api.post("admin/stores", {
      data: {
        retailerId: retailer.id,
        cityId: toronto.id,
        name: `E2E Deal Grocer ${run} Queen West`,
        address: { line1: "1 Example St", postalCode: "M5V 2T6" },
        enabled: true,
      },
    }),
  );
  const brand = `E2E Farm ${run}`;
  const product = await created<{ id: string; slug: string; displayName: string }>(
    await api.post("admin/products", {
      data: { name: "Greek Yogurt", brand, categoryId: dairy.id, soldBy: "package", size: "650 g", countryCodes: ["CA"], enabled: true },
    }),
  );
  await api.dispose();
  return { retailer, store, product, brand, productPath: `${TORONTO}/products/${product.slug}` };
}

test.describe("Deals", () => {
  test("staff enter a deal, a reviewer approves it, it is listed across the site, then it ends", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const { retailer, store, product, brand, productPath } = await prepareCatalogue(run);
    const expiry = torontoDate(7);
    const endsLabel = `Ends ${new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${expiry}T00:00:00Z`))}`;

    // 1. An admin enters the deal from the admin area. It waits for review.
    await page.goto("/login?next=/admin/deals");
    await signIn(page, E2E_ADMIN.email);
    await expect(page.getByRole("heading", { level: 1, name: "Deals" })).toBeVisible();
    await page.getByRole("link", { name: "Add deal" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Add deal" })).toBeVisible();
    await page.getByRole("textbox", { name: "Find the product (name, brand or barcode)" }).fill(brand);
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name: `Add a deal for ${product.displayName}` }).click();
    await expect(page.getByRole("combobox", { name: "Retailer" })).toBeVisible();

    await page.getByRole("combobox", { name: "Retailer" }).selectOption(retailer.id);
    await page.getByRole("combobox", { name: "Store" }).selectOption(store.id);
    await page.getByRole("textbox", { name: /^Sale price/ }).fill("3.99");
    await page.getByRole("textbox", { name: /^Regular price/ }).fill("9.99");
    await page.getByLabel(/^Last day/).fill(expiry);
    await page.getByRole("textbox", { name: /^Headline/ }).fill("E2E flyer special");
    await page.getByRole("textbox", { name: /^Link to the offer/ }).fill("https://www.example.com/e2e-flyer");
    await expect(page.getByRole("checkbox", { name: /^Publish now/ })).not.toBeChecked();
    await page.getByRole("button", { name: "Save deal" }).click();
    await expect(page).toHaveURL(/\/admin\/deals\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByText("Deal saved. It is waiting for a data reviewer.")).toBeVisible();
    const dealAdminPath = new URL(page.url()).pathname;
    // The discount is computed by DealsHub: (9.99 - 3.99) / 9.99 = 60.06%.
    await expect(page.getByText("Regular $9.99 · 60% off")).toBeVisible();

    // Not public before review.
    await page.goto(productPath);
    await expect(page.getByRole("heading", { level: 1, name: "Greek Yogurt" })).toBeVisible();
    await expect(page.getByText("No verified prices right now")).toBeVisible();

    // 2. A data reviewer approves it from the review queue.
    await page.goto("/admin");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login\?signedOut=1$/);
    await page.goto("/login?next=/admin/deals");
    await signIn(page, E2E_REVIEWER.email);
    await expect(page.getByRole("heading", { level: 1, name: "Deals" })).toBeVisible();
    await page.getByRole("link", { name: product.displayName, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: product.displayName })).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Deal approved. It is live on the website.")).toBeVisible();

    // 3. The product page lists the offer, the lowest price, and the start of its price history.
    await page.goto(productPath);
    const offers = page.getByRole("table", { name: /Current prices for .*Greek Yogurt in Toronto/ });
    await expect(offers.getByRole("link", { name: store.name })).toBeVisible();
    await expect(offers.getByText("60% off")).toBeVisible();
    await expect(offers.getByText("Lowest price")).toBeVisible();
    // A column from tablet width up, a line under the price on phones.
    await expect(offers.getByText(endsLabel).filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Lowest verified price")).toBeVisible();
    await expect(page.getByText(/Not enough history for a chart yet: 1 verified price on 1 day/)).toBeVisible();

    // 4. The city's deals page, filtered by retailer.
    await page.goto(`${TORONTO}/deals`);
    await expect(page.getByRole("heading", { level: 1, name: "Grocery deals in Toronto" })).toBeVisible();
    await page.getByText(/^More filters/).click();
    await page.getByRole("combobox", { name: "Retailer" }).selectOption(retailer.slug);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(new RegExp(`/deals\\?retailer=${retailer.slug}`));
    await expect(page.getByRole("list", { name: "Active filters" }).getByRole("link", { name: new RegExp(retailer.name) })).toBeVisible();
    const card = page.getByRole("article").filter({ has: page.getByRole("link", { name: store.name }) });
    await expect(card.getByText("E2E flyer special")).toBeVisible();
    await expect(card.getByText(endsLabel)).toBeVisible();

    // 5. Search from the header finds the product with its best offer.
    const search = page.getByRole("combobox", { name: "Search products, brands and stores" });
    await search.fill(brand);
    await search.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: `Results for “${brand}”` })).toBeVisible();
    const result = page.getByRole("article").filter({ has: page.getByRole("link", { name: "Greek Yogurt", exact: true }) });
    await expect(result.getByText("$3.99")).toBeVisible();
    await expect(result.getByText(`at ${retailer.name}, ${store.name}`)).toBeVisible();

    // 6. The city home page features it.
    await page.goto(TORONTO);
    await expect(page.getByRole("heading", { name: "Featured deals in Toronto" })).toBeVisible();
    await expect(page.locator(`main a[href="${productPath}"]`).first()).toBeVisible();

    // 7. The reviewer ends the deal: it leaves every public page; its verified history is kept.
    await page.goto(dealAdminPath);
    await page.getByRole("button", { name: "End now" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "End deal" }).click();
    await expect(page.getByText("Deal ended. It no longer shows on the website.")).toBeVisible();
    await page.goto(productPath);
    await expect(page.getByText("No verified prices right now")).toBeVisible();
    await expect(page.getByText(/Not enough history for a chart yet: 1 verified price on 1 day/)).toBeVisible();
    await page.goto(`${TORONTO}/deals?retailer=${retailer.slug}`);
    await expect(page.getByText("No deals match these filters")).toBeVisible();
  });

  test("an unusually large discount must be confirmed; data reviewers review deals but do not enter them", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const { retailer, store, product } = await prepareCatalogue(run);

    await page.goto(`/login?next=${encodeURIComponent(`/admin/deals/new?productId=${product.id}`)}`);
    await signIn(page, E2E_ADMIN.email);
    await expect(page.getByRole("combobox", { name: "Retailer" })).toBeVisible();
    await page.getByRole("combobox", { name: "Retailer" }).selectOption(retailer.id);
    await page.getByRole("combobox", { name: "Store" }).selectOption(store.id);
    await page.getByRole("textbox", { name: /^Sale price/ }).fill("0.99");
    await page.getByRole("textbox", { name: /^Regular price/ }).fill("9.99");
    await page.getByRole("textbox", { name: /^Note on the source/ }).fill("In-store shelf tag");
    await page.getByRole("button", { name: "Save deal" }).click();
    // 90% off: the API asks for an explicit check; what was typed is kept.
    await expect(page.getByRole("alert").filter({ hasText: "discount is unusual" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: /^Sale price/ })).toHaveValue("0.99");
    await page.getByRole("checkbox", { name: /this discount is real/ }).check();
    await page.getByRole("button", { name: "Save deal" }).click();
    await expect(page).toHaveURL(/\/admin\/deals\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByText("Regular $9.99 · 90% off")).toBeVisible();

    // A data reviewer can review deals but not enter them.
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.goto("/login?next=/admin/deals");
    await signIn(page, E2E_REVIEWER.email);
    await expect(page.getByRole("heading", { level: 1, name: "Deals" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add deal" })).toHaveCount(0);
    await page.goto("/admin/deals/new");
    await expect(page.getByText("Your role can view deals but not add them.")).toBeVisible();
  });
});
