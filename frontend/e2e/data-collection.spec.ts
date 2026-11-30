import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { type APIRequestContext, type APIResponse, expect, type Page, request, test, type TestInfo } from "@playwright/test";
import { E2E_ADMIN, E2E_COLLECTOR_TOKEN, E2E_REVIEWER, E2E_STAFF_PASSWORD } from "./support/accounts";

/**
 * Phase 5 journey: a super admin records an authorised feed for a retailer, approves its
 * permission, enables it and starts a collection; the REAL Python collector (scrapers/) claims the
 * run and reads a local test feed served by this test; the offer whose barcode is in the catalogue
 * becomes a deal waiting for review, the unknown product waits in "Collected listings", where a
 * product is created from it; a reviewer approves the collected deal and it shows on the product
 * page. Revoking the permission then disables the source.
 *
 * The feed is test data served on 127.0.0.1 for this run only; no retailer is contacted.
 */

const API_BASE = `http://localhost:${process.env.E2E_API_PORT ?? 4100}/api/v1/`;
const SCRAPERS = path.resolve(__dirname, "../../scrapers");

function runId(testInfo: TestInfo): string {
  return `${Date.now().toString(36)}${testInfo.project.name.startsWith("mobile") ? "m" : "d"}`;
}

function ean13(twelve: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(twelve[11 - i]) * (i % 2 === 0 ? 3 : 1);
  return `${twelve}${(10 - (sum % 10)) % 10}`;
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

async function created<T>(response: APIResponse): Promise<T> {
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).data as T;
}

/** The Python interpreter of the collectors' virtual environment. */
function collectorPython(): string {
  const candidates = [path.join(SCRAPERS, ".venv", "Scripts", "python.exe"), path.join(SCRAPERS, ".venv", "bin", "python")];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`The Python collectors are not installed: create ${path.join(SCRAPERS, ".venv")} (see scrapers/README.md)`);
  return found;
}

/** Runs `python -m services.agent --once`: the collector claims the queued run and performs it. */
function runCollectorOnce(): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(collectorPython(), ["-m", "services.agent", "--once"], {
      cwd: SCRAPERS,
      env: {
        ...process.env,
        BACKEND_API_URL: API_BASE.replace(/\/api\/v1\/$/, ""),
        SCRAPER_API_TOKEN: E2E_COLLECTOR_TOKEN,
        // The test feed is served on this machine.
        ALLOW_PRIVATE_NETWORK: "true",
        COLLECTOR_ID: "e2e-collector",
        LOG_LEVEL: "WARNING",
      },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += String(chunk)));
    child.stderr.on("data", (chunk) => (output += String(chunk)));
    child.on("close", (code) => resolve({ code, output }));
  });
}

function serveFeed(body: unknown): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      if (req.url === "/offers.json") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      } else {
        res.writeHead(404).end();
      }
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/offers.json` }));
  });
}

test.describe("Data collection", () => {
  test("a super admin approves and runs an authorised feed; collected offers are matched, reviewed and published", async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const run = runId(testInfo);
    const api = await adminApi();
    const locations: { code: string; regions: { slug: string; cities: { id: string; slug: string }[] }[] }[] = (await (await api.get("admin/locations")).json()).data;
    const toronto = locations.find((c) => c.code === "CA")!.regions.find((r) => r.slug === "ontario")!.cities.find((c) => c.slug === "toronto")!;
    const dairy = ((await (await api.get("admin/categories")).json()).data as { id: string; slug: string }[]).find((c) => c.slug === "dairy-and-eggs")!;
    const retailer = await created<{ id: string; name: string }>(
      await api.post("admin/retailers", { data: { name: `E2E Feed Grocer ${run}`, countryCode: "CA", websiteUrl: "https://www.example.com", enabled: true } }),
    );
    const storeId = `E2E-${run}`;
    const store = await created<{ id: string; name: string }>(
      await api.post("admin/stores", {
        data: { retailerId: retailer.id, cityId: toronto.id, name: `E2E Feed Grocer ${run} Annex`, address: { line1: "1 Example St", postalCode: "M5V 2T6" }, externalStoreId: storeId, enabled: true },
      }),
    );
    const barcode = ean13(`4${Date.now().toString().slice(-11)}`);
    const brand = `E2E Feed Farm ${run}`;
    const product = await created<{ id: string; slug: string; displayName: string }>(
      await api.post("admin/products", { data: { name: "Skyr", brand, categoryId: dairy.id, soldBy: "package", size: "500 g", barcodes: [barcode], countryCodes: ["CA"], enabled: true } }),
    );
    await api.dispose();

    const offers = {
      format: "dealshub-feed/1",
      offers: [
        { id: `${run}-1`, product: { id: `sku-${run}-1`, name: `${brand} Skyr`, size: "500 g", barcode }, store: storeId, price: "$4.49", regularPrice: "5.99", validFrom: torontoDate(0), validTo: torontoDate(6), url: "https://feeds.example.com/offers/1" },
        { id: `${run}-2`, product: { id: `sku-${run}-2`, name: `Mystery Oat Bites ${run}`, brand: `E2E Snacks ${run}`, size: "300 g" }, store: storeId, price: "2 for $6", validTo: torontoDate(6), url: "https://feeds.example.com/offers/2" },
        { id: `${run}-3`, product: { name: "Unpriced item" }, store: storeId, price: "from $2.99" },
      ],
      next: null,
    };
    const feed = await serveFeed(offers);

    try {
      // 1. Record the source; it starts pending and disabled.
      await page.goto("/login?next=/admin/sources");
      await signIn(page, E2E_ADMIN.email);
      await expect(page.getByRole("heading", { level: 1, name: "Sources" })).toBeVisible();
      await page.getByRole("link", { name: "Add source" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Add source" })).toBeVisible();
      await page.getByRole("textbox", { name: "Name" }).fill(`Weekly feed ${run}`);
      await page.getByRole("combobox", { name: "Retailer" }).selectOption(retailer.id);
      await page.getByRole("textbox", { name: /^Feed or API address/ }).fill(feed.url);
      await page.getByRole("button", { name: "Save source" }).click();
      await expect(page).toHaveURL(/\/admin\/sources\/[a-f0-9]{24}\?created=1$/);
      await expect(page.getByText(/Not collectable yet:/)).toBeVisible();
      const sourcePath = new URL(page.url()).pathname;

      // 2. Approve the permission record, then enable and collect.
      await page.getByRole("checkbox", { name: "Automated collection is allowed" }).check();
      await page.getByRole("checkbox", { name: "Publishing the data is allowed" }).check();
      await page.getByLabel("Terms reviewed on").fill(torontoDate(-1));
      await page.getByRole("textbox", { name: /^Evidence of permission/ }).fill("E2E test feed served by this test run only");
      await page.getByRole("button", { name: "Approve permission" }).click();
      await expect(page.getByText("Permission approved.")).toBeVisible();
      await page.getByRole("button", { name: "Enable" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Enable" }).click();
      await expect(page.getByText(/^Source enabled\./)).toBeVisible();
      await page.getByRole("button", { name: "Collect now" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Collect now" }).click();
      await expect(page).toHaveURL(/\/admin\/sync-runs\/[a-f0-9]{24}\?queued=1$/);
      const runPath = new URL(page.url()).pathname;

      // 3. The Python collector performs the run (older runs left queued by earlier test runs go first).
      const runApi = await adminApi();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const collector = await runCollectorOnce();
        expect(collector.code === 0 || collector.code === 1, collector.output).toBeTruthy();
        const status = (await (await runApi.get(`admin/sync-runs/${runPath.split("/").pop()}`)).json()).data.status as string;
        if (status !== "queued" && status !== "running") break;
      }
      await runApi.dispose();
      await page.goto(runPath);
      await expect(page.getByText("Some records refused")).toBeVisible();
      const summary = page.locator("dl").first();
      await expect(summary.getByText("Read from the source").locator("xpath=following-sibling::dd[1]")).toHaveText("3");
      await expect(summary.getByText(/^New offers/).locator("xpath=following-sibling::dd[1]")).toHaveText("1");
      await expect(summary.getByText("Waiting to be matched to a product").locator("xpath=following-sibling::dd[1]")).toHaveText("1");
      await expect(page.getByText("not a single price: 'from $2.99'")).toBeVisible();

      // 4. The unknown product waits in Collected listings; a product is created from it.
      await page.goto("/admin/matching/listings");
      await page.getByRole("link", { name: new RegExp(`Mystery Oat Bites ${run}`) }).click();
      await expect(page.getByRole("heading", { level: 1, name: new RegExp(`Mystery Oat Bites ${run}`) })).toBeVisible();
      await expect(page.getByText(/2 for|6\.00 CAD/).first()).toBeVisible();
      // Open when similar products were found (e.g. created by an earlier run of this test).
      const category = page.getByRole("combobox", { name: "Category" });
      if (!(await category.isVisible())) await page.getByText("Create a new product from this listing").click();
      await category.selectOption(dairy.id);
      await page.getByRole("button", { name: "Create product and link" }).click();
      await expect(page.getByText(/^Product created and linked\./)).toBeVisible();

      // 5. A reviewer approves the collected deal; it shows on the product page.
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.goto("/login?next=/admin/deals");
      await signIn(page, E2E_REVIEWER.email);
      await expect(page.getByRole("heading", { level: 1, name: "Deals" })).toBeVisible();
      await page.getByRole("link", { name: product.displayName, exact: true }).click();
      await expect(page.getByText(`Collected from Weekly feed ${run}; waiting for review`)).toBeVisible();
      await page.getByRole("button", { name: "Approve" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Approve" }).click();
      await expect(page.getByText("Deal approved. It is live on the website.")).toBeVisible();
      await page.goto(`/ca/ontario/toronto/products/${product.slug}`);
      const table = page.getByRole("table", { name: /Current prices for/ });
      await expect(table.getByRole("link", { name: store.name })).toBeVisible();
      await expect(table.getByText("$4.49")).toBeVisible();

      // 6. Revoking the permission stops the source.
      await page.goto("/admin");
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.goto(`/login?next=${encodeURIComponent(sourcePath)}`);
      await signIn(page, E2E_ADMIN.email);
      await page.getByText("Record a decision").click();
      await page.getByRole("radio", { name: "Revoke" }).check();
      await page.getByRole("textbox", { name: "Reason" }).fill("End of the E2E test");
      await page.getByRole("button", { name: "Revoke permission" }).click();
      await expect(page.getByText(/^Permission revoked\./)).toBeVisible();
      await expect(page.getByRole("button", { name: "Collect now" })).toHaveCount(0);
    } finally {
      feed.server.close();
    }
  });

  test("data reviewers see sources but cannot add them or decide permissions", async ({ page }) => {
    await page.goto("/login?next=/admin/sources");
    await signIn(page, E2E_REVIEWER.email);
    await expect(page.getByRole("heading", { level: 1, name: "Sources" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add source" })).toHaveCount(0);
    await page.goto("/admin/sources/new");
    await expect(page.getByText("Your role can view sources but not add them.")).toBeVisible();
  });
});
