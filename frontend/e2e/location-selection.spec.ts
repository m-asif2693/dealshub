import { expect, test } from "@playwright/test";

/**
 * Phase 1 journey: open the site -> select Canada -> Ontario -> Toronto -> land on the
 * Toronto page. (Later phases extend this with search, comparison, favorites, lists and
 * the cheapest basket.)
 */

test.describe("Location selection", () => {
  test("a first-time visitor chooses Canada > Ontario > Toronto and lands on the Toronto page", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Find the Best Grocery Deals Near You" })).toBeVisible();

    await page.getByLabel("Country").selectOption("ca");
    await page.getByLabel("Province or territory").selectOption("ontario");
    await page.getByLabel("City").selectOption("toronto");
    await page.getByLabel(/Postal code/).fill("m5v 2t6");
    await page.getByRole("button", { name: "Show deals" }).click();

    await expect(page).toHaveURL(/\/ca\/ontario\/toronto$/);
    await expect(page).toHaveTitle("Grocery Deals in Toronto, Ontario | DealsHub");
    await expect(page.getByText("Current location: Toronto, ON")).toBeAttached();
    // Deals, or an honest empty state, depending on what is live in the test database.
    await expect(page.getByRole("link", { name: "Explore deals in Toronto" })).toBeVisible();
    await expect(page.getByText("Prices in Canadian dollars (CAD)")).toBeVisible();

    // A returning visitor goes straight to their city.
    await page.goto("/");
    await expect(page).toHaveURL(/\/ca\/ontario\/toronto$/);

    // The saved choice (including the postal code) is pre-filled when changing location.
    await page.goto("/location");
    await expect(page.getByLabel("City")).toHaveValue("toronto");
    await expect(page.getByLabel(/Postal code/)).toHaveValue("M5V 2T6");
  });

  test("rejects a postal code that is valid but outside the selected city", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("City")).toHaveValue("toronto");
    await page.getByLabel(/Postal code/).fill("L5B 1M2");
    await page.getByRole("button", { name: "Show deals" }).click();

    await expect(page.getByText("L5B 1M2 is not a postal code in Toronto")).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test("catches a malformed postal code before contacting the server", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("City")).toHaveValue("toronto");
    await page.getByLabel(/Postal code/).fill("12345");
    await page.getByRole("button", { name: "Show deals" }).click();

    await expect(page.getByText("Enter a valid Canadian postal code, e.g. M5V 2T6")).toBeVisible();
  });

  test("a location that is not available returns 404 with a helpful page", async ({ page }) => {
    const response = await page.goto("/ca/ontario/vancouver");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "We couldn't find that page" })).toBeVisible();
    await page.getByRole("link", { name: "Choose a location" }).click();
    await expect(page).toHaveURL(/\/location$/);
  });
});

test.describe("SEO", () => {
  test("search engines receive server-rendered metadata for city pages", async ({ request }) => {
    const response = await request.get("/ca/ontario/toronto", {
      headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
    });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain("<title>Grocery Deals in Toronto, Ontario | DealsHub</title>");
    expect(html).toMatch(/<link rel="canonical" href="http:\/\/localhost:\d+\/ca\/ontario\/toronto"/);
    expect(html).toContain("Find the Best Grocery Deals Near You");
  });

  test("unknown locations are not indexable", async ({ request }) => {
    const response = await request.get("/ca/ontario/atlantis", {
      headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
    });
    expect(response.status()).toBe(404);
    expect(await response.text()).toContain('<meta name="robots" content="noindex');
  });

  test("robots.txt and the sitemap list the available cities", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toMatch(/Sitemap: http:\/\/localhost:\d+\/sitemap\.xml/);

    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toMatch(/<loc>http:\/\/localhost:\d+\/ca\/ontario\/toronto<\/loc>/);
  });
});
