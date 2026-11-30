import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type APIRequestContext, type APIResponse, expect, type Page, request, test, type TestInfo } from "@playwright/test";
import { E2E_ADMIN, E2E_MAIL_DIR_NAME, E2E_STAFF_PASSWORD } from "./support/accounts";

/**
 * Phase 7 journeys. (1) A shopper creates an account in Toronto, saves a product, tracks its price
 * with a target the current verified offer already meets (an alert appears), builds a list with
 * two catalogue products and a custom item, gets the cheapest basket (split across two stores,
 * then a single store), compares two products and updates the profile. (2) A shopper resets a
 * forgotten password through the emailed link (read from the E2E API's mail outbox) and deletes
 * the account.
 *
 * Retailers, stores, products and live deals are created through the API by the E2E super admin
 * (their screens are covered by earlier journeys). Names are unique per run.
 */

const API_BASE = `http://localhost:${process.env.E2E_API_PORT ?? 4100}/api/v1/`;
const TORONTO = "/ca/ontario/toronto";
const PASSWORD = "a-long-shopper-passphrase";

function runId(testInfo: TestInfo): string {
  return `${Date.now().toString(36)}${testInfo.project.name.startsWith("mobile") ? "m" : "d"}`;
}

function torontoDate(days: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(Date.now() + days * 86_400_000),
  );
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

/** Two Toronto retailers with a store each, milk and butter, and live (published) deals. */
async function prepare(run: string) {
  const api = await adminApi();
  const countries: { code: string; regions: { slug: string; cities: { id: string; slug: string }[] }[] }[] = (await (await api.get("admin/locations")).json()).data;
  const toronto = countries.find((country) => country.code === "CA")!.regions.find((region) => region.slug === "ontario")!.cities.find((city) => city.slug === "toronto")!;
  const tree: { id: string; slug: string }[] = (await (await api.get("admin/categories")).json()).data;
  const dairy = tree.find((category) => category.slug === "dairy-and-eggs")!;
  const grocer = async (name: string) => {
    const retailer = await created<{ id: string; slug: string; name: string }>(
      await api.post("admin/retailers", { data: { name, countryCode: "CA", websiteUrl: "https://www.example.com", enabled: true } }),
    );
    const store = await created<{ id: string; slug: string; name: string }>(
      await api.post("admin/stores", { data: { retailerId: retailer.id, cityId: toronto.id, name: `${name} Annex`, address: { line1: "5 Example St", postalCode: "M5V 2T6" }, enabled: true } }),
    );
    return { retailer, store };
  };
  const a = await grocer(`E2E Basket Grocer A ${run}`);
  const b = await grocer(`E2E Basket Grocer B ${run}`);
  const brand = `E2E Dairy ${run}`;
  const milk = await created<{ id: string; slug: string; displayName: string }>(
    await api.post("admin/products", { data: { name: "Milk 2%", brand, categoryId: dairy.id, soldBy: "package", size: "2 L", countryCodes: ["CA"], enabled: true } }),
  );
  const butter = await created<{ id: string; slug: string; displayName: string }>(
    await api.post("admin/products", { data: { name: "Salted Butter", brand, categoryId: dairy.id, soldBy: "package", size: "454 g", countryCodes: ["CA"], enabled: true } }),
  );
  const deal = (productId: string, grocerInfo: { retailer: { id: string }; store: { id: string } }, salePrice: string) =>
    api.post("admin/deals", {
      data: {
        productId,
        retailerId: grocerInfo.retailer.id,
        scope: "store",
        storeId: grocerInfo.store.id,
        salePrice,
        startDate: torontoDate(-1),
        expiryDate: torontoDate(6),
        sourceUrl: "https://www.example.com/e2e-flyer",
        publish: true,
      },
    });
  await created(await deal(milk.id, a, "3.49"));
  await created(await deal(butter.id, a, "5.99"));
  await created(await deal(butter.id, b, "4.49"));
  await api.dispose();
  return { a, b, milk, butter, brand };
}

async function register(page: Page, name: string, email: string) {
  await page.goto("/register");
  await expect(page.getByRole("heading", { level: 1, name: "Create an account" })).toBeVisible();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByLabel("Repeat the password").fill(PASSWORD);
  await page.getByRole("combobox", { name: /^Your city/ }).selectOption({ label: "Toronto, Ontario" });
  await page.getByRole("button", { name: "Create account" }).click();
}

async function openAccountMenu(page: Page, firstName: string) {
  await page.locator("summary").filter({ hasText: firstName }).click();
}

test.describe("Shopper features", () => {
  test("a shopper saves, tracks, builds a list, gets the cheapest basket and compares products", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const { a, b, milk, butter } = await prepare(run);
    const milkPath = `${TORONTO}/products/${milk.slug}`;
    const butterPath = `${TORONTO}/products/${butter.slug}`;

    // 1. A new account in Toronto lands on the city's pages, signed in.
    await register(page, "Sam Basket", `sam-${run}@example.test`);
    await expect(page).toHaveURL(new RegExp(`${TORONTO}\\?welcome=1$`));
    await expect(page.locator("summary").filter({ hasText: "Sam" })).toBeVisible();

    // 2. Save the milk and track its price: the verified $3.49 already meets the $3.50 target.
    await page.goto(milkPath);
    const tools = page.getByRole("heading", { name: "Your tools" }).locator("xpath=ancestor::*[@data-slot='card'][1]");
    await tools.getByRole("button", { name: "Save product" }).click();
    await expect(tools.getByRole("button", { name: "Saved" })).toBeVisible();
    await tools.getByRole("textbox", { name: /Target price/ }).fill("3.50");
    await tools.getByRole("button", { name: "Track price" }).click();
    await expect(tools.getByText(/Tracking: alert at \$3\.50 or less\./)).toBeVisible();

    // 3. Start a list from the product page, then add the butter to it.
    await tools.getByRole("combobox", { name: "List" }).selectOption("new");
    await tools.getByRole("textbox", { name: "Name of the new list" }).fill(`Weekly ${run}`);
    await tools.getByRole("button", { name: "Add to list" }).click();
    await expect(tools.getByText("Added to your list.")).toBeVisible();
    await tools.getByRole("button", { name: "Compare" }).click();
    await page.goto(butterPath);
    const butterTools = page.getByRole("heading", { name: "Your tools" }).locator("xpath=ancestor::*[@data-slot='card'][1]");
    await butterTools.getByRole("combobox", { name: "List" }).selectOption({ label: `Weekly ${run}` });
    await butterTools.getByRole("button", { name: "Add to list" }).click();
    await expect(butterTools.getByText("Added to your list.")).toBeVisible();
    await butterTools.getByRole("button", { name: "Compare" }).click();
    await butterTools.getByRole("link", { name: "Open the list" }).click();

    // 4. The list: a custom item is listed but never priced, so the estimate says it's incomplete.
    await expect(page.getByRole("heading", { level: 1, name: `Weekly ${run}` })).toBeVisible();
    await page.getByRole("textbox", { name: "Item" }).fill("Birthday candles");
    await page.getByRole("button", { name: "Add item" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Birthday candles" }).getByText("Not in the catalogue")).toBeVisible();
    // Cheapest price per item: milk 3.49 (A) + butter 4.49 (B).
    await expect(page.getByText("$7.98", { exact: true })).toBeVisible();
    await expect(page.getByText(/Incomplete estimate: 1 item has no verified price/)).toBeVisible();

    // 5. The cheapest basket: two stores beat one; with one store only, A has both products.
    await page.getByRole("link", { name: "Cheapest basket" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Cheapest basket" })).toBeVisible();
    const plan = page.getByRole("table").first();
    await expect(page.getByText("$7.98").first()).toBeVisible();
    await expect(plan.getByRole("row").filter({ hasText: "Salted Butter" })).toContainText(b.retailer.name);
    await expect(plan.getByRole("row").filter({ hasText: "Milk 2%" })).toContainText(a.retailer.name);
    await expect(page.getByText(/Birthday candles \(your own item, never priced\)/)).toBeVisible();
    await expect(page.getByText("Visiting 2 stores saves $1.50 compared with the best single store.")).toBeVisible();
    await page.getByRole("combobox", { name: "Stores you're willing to visit" }).selectOption("1");
    await page.getByRole("button", { name: "Recalculate" }).click();
    await expect(page).toHaveURL(/maxStores=1/);
    await expect(page.getByRole("table").first().getByRole("row").filter({ hasText: "Salted Butter" })).toContainText(a.retailer.name);
    await expect(page.getByText("$9.48").first()).toBeVisible();

    // 6. Favourites and the price alert.
    await page.goto("/favorites");
    await expect(page.getByRole("link", { name: milk.displayName })).toBeVisible();
    await expect(page.getByText(`Best price at ${a.retailer.name}`, { exact: false })).toBeVisible();
    await page.goto("/price-alerts");
    const alert = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: milk.displayName }) }).first();
    await expect(alert).toContainText("$3.49");
    await expect(alert).toContainText("Your target: $3.50.");
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(page.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);

    // 7. Comparison of the two products picked on their pages.
    await page.goto(`${TORONTO}/compare?products=${milk.slug},${butter.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: "Compare products" })).toBeVisible();
    await expect(page.getByRole("link", { name: milk.displayName })).toBeVisible();
    await expect(page.getByText("Reference", { exact: true })).toBeVisible();
    await expect(page.getByText("Alternative", { exact: true })).toBeVisible();

    // 8. Profile, then sign out from the account menu.
    await page.goto("/account");
    await page.getByRole("textbox", { name: "Name" }).fill("Samira Basket");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile saved.")).toBeVisible();
    await openAccountMenu(page, "Samira");
    await page.getByRole("navigation", { name: "Your account" }).getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/login\?signedOut=1$/);
    await page.goto("/shopping-lists");
    await expect(page).toHaveURL(/\/login\?next=%2Fshopping-lists$/);
  });

  test("a shopper resets a forgotten password from the emailed link, then deletes the account", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const email = `forgetful-${run}@example.test`;
    const api = await request.newContext({ baseURL: API_BASE });
    await created(await api.post("auth/register", { data: { name: "Forgetful Shopper", email, password: PASSWORD, location: { country: "ca", region: "ontario", city: "toronto" } } }));
    await api.dispose();

    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot your password?" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Reset your password" })).toBeVisible();
    await page.getByRole("textbox", { name: "Email" }).fill(email);
    await page.getByRole("button", { name: "Email me a reset link" }).click();
    await expect(page.getByText(`If an account uses ${email}, we've sent it a link`)).toBeVisible();

    // The E2E API's outbox (MAIL_DRIVER=file): the newest message to this address.
    const dir = path.join(tmpdir(), E2E_MAIL_DIR_NAME);
    let link: string | null = null;
    await expect(async () => {
      for (const file of (await readdir(dir)).sort().reverse()) {
        const message = JSON.parse(await readFile(path.join(dir, file), "utf8")) as { to: string; text: string };
        if (message.to === email) {
          link = /http:\/\/\S+reset-password\?token=\S+/.exec(message.text)?.[0] ?? null;
          break;
        }
      }
      expect(link).not.toBeNull();
    }).toPass({ timeout: 10_000 });

    await page.goto(link!);
    await page.getByLabel(/^New password/).fill("a-brand-new-passphrase");
    await page.getByLabel("Repeat the new password").fill("a-brand-new-passphrase");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("Your password was changed. Sign in with the new one.")).toBeVisible();
    // The link works once.
    await page.goto(link!);
    await page.getByLabel(/^New password/).fill("yet-another-passphrase");
    await page.getByLabel("Repeat the new password").fill("yet-another-passphrase");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByText("This reset link is invalid or has expired. Ask for a new one.")).toBeVisible();

    await page.goto("/login");
    await page.getByRole("textbox", { name: "Email" }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill("a-brand-new-passphrase");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(new RegExp(`${TORONTO}$`));

    await page.goto("/account");
    await page.getByRole("button", { name: "Delete my account" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel("Your password").fill("a-brand-new-passphrase");
    await dialog.getByRole("button", { name: "Delete account" }).click();
    await expect(page.getByText("Your account and everything in it were deleted.")).toBeVisible();
    await page.getByRole("textbox", { name: "Email" }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill("a-brand-new-passphrase");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
  });
});
