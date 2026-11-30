import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { E2E_ADMIN, E2E_REVIEWER, E2E_STAFF_PASSWORD } from "./support/accounts";

/**
 * Phase 2 journey: a staff member signs in, adds a Toronto retailer (with a permitted logo) and
 * one of its stores, and the store appears on the public site; archiving removes it again.
 * Also covers access control, session renewal and sign-out against the real API.
 */

async function signIn(page: Page, email: string, password = E2E_STAFF_PASSWORD) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("Admin: sign-in", () => {
  test("the admin area requires a staff sign-in and returns to the requested page", async ({ page }) => {
    await page.goto("/admin/stores");
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fstores$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    await signIn(page, E2E_ADMIN.email, "definitely-the-wrong-password");
    // (Next.js also renders an empty role="alert" route announcer.)
    await expect(page.getByRole("alert").filter({ hasText: "Email or password is incorrect." })).toBeVisible();

    await signIn(page, E2E_ADMIN.email);
    await expect(page).toHaveURL(/\/admin\/stores$/);
    await expect(page.getByRole("heading", { level: 1, name: "Stores" })).toBeVisible();
  });

  test("an expired access token is renewed transparently; an invalid session goes back to sign-in", async ({ page, context }) => {
    await page.goto("/login");
    await signIn(page, E2E_ADMIN.email);
    await expect(page).toHaveURL(/\/admin$/);
    const origin = new URL(page.url()).origin;

    const before = await context.cookies();
    const accessCookie = before.find((cookie) => cookie.name === "dh_at");
    const refreshBefore = before.find((cookie) => cookie.name === "dh_rt")?.value;
    expect(accessCookie?.httpOnly).toBe(true);
    expect(accessCookie?.sameSite).toBe("Lax");
    expect(refreshBefore).toBeTruthy();

    // Simulate an access token that has expired: proxy.ts renews it with the refresh token.
    await context.addCookies([{ name: "dh_at", value: "expired.access.token", url: origin }]);
    await page.goto("/admin/retailers");
    await expect(page.getByRole("heading", { level: 1, name: "Retailers" })).toBeVisible();
    const after = await context.cookies();
    expect(after.find((cookie) => cookie.name === "dh_at")?.value).not.toBe("expired.access.token");
    expect(after.find((cookie) => cookie.name === "dh_rt")?.value).not.toBe(refreshBefore);

    // A refresh token the API does not accept ends the session.
    await context.clearCookies({ name: "dh_at" });
    await context.addCookies([{ name: "dh_rt", value: "A".repeat(43), url: origin }]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("signing out ends the session", async ({ page }) => {
    await page.goto("/login");
    await signIn(page, E2E_ADMIN.email);
    await expect(page).toHaveURL(/\/admin$/);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login\?signedOut=1$/);
    await expect(page.getByText("You have been signed out.")).toBeVisible();
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("Admin: retailers and stores", () => {
  test("an admin adds a Toronto retailer and store, which appear on the public site until archived", async ({ page }, testInfo) => {
    const run = `${Date.now().toString(36)}${testInfo.project.name.startsWith("mobile") ? "m" : "d"}`;
    const retailerName = `E2E Grocer ${run}`;
    const retailerSlug = `e2e-grocer-${run}`;
    const storeName = `E2E Grocer Harbourfront ${run}`;
    const storePath = `/ca/ontario/toronto/stores/e2e-grocer-harbourfront-${run}`;

    await page.goto("/login");
    await signIn(page, E2E_ADMIN.email);
    await expect(page.getByRole("heading", { name: `Welcome, ${E2E_ADMIN.name}` })).toBeVisible();

    // 1. Retailer
    await page.goto("/admin/retailers/new");
    await page.getByLabel("Name", { exact: true }).fill(retailerName);
    await expect(page.getByText(`Leave empty to use “${retailerSlug}”.`)).toBeVisible();
    await page.getByLabel(/^Website/).fill("https://www.example.com");
    await page.getByLabel(/^Official weekly flyer page/).fill("https://www.example.com/flyer");
    await page.getByRole("checkbox", { name: "Show on the website" }).check();
    await page.getByRole("button", { name: "Create retailer" }).click();
    await expect(page).toHaveURL(/\/admin\/retailers\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByRole("heading", { level: 1, name: retailerName })).toBeVisible();
    await expect(page.getByText(/^Retailer created\./)).toBeVisible();

    // 2. Logo, with the reason DealsHub may display it
    await page.getByLabel("Logo image").setInputFiles(path.join(__dirname, "fixtures", "test-logo.png"));
    await page.getByLabel("Why may DealsHub display this logo?").selectOption("retailer_provided");
    await page.getByRole("checkbox", { name: "I confirm DealsHub has permission to display this logo." }).check();
    await page.getByRole("button", { name: "Upload logo" }).click();
    await expect(page.getByText("Logo uploaded.")).toBeVisible();
    await expect(page.getByRole("img", { name: `${retailerName} logo` })).toBeVisible();

    // 3. Store: the API rejects a postal code outside Toronto, and the form keeps the input
    await page.getByRole("link", { name: "Add store" }).click();
    await expect(page).toHaveURL(/\/admin\/stores\/new\?retailerId=[a-f0-9]{24}$/);
    await expect(page.getByLabel("City", { exact: true })).toHaveValue(/^[a-f0-9]{24}$/);
    await page.getByLabel("Store name").fill(storeName);
    await page.getByLabel("Street address").fill("10 Queens Quay W");
    await page.getByLabel("Postal code", { exact: true }).fill("K1A 0B1");
    await page.getByRole("button", { name: "Create store" }).click();
    await expect(page.getByText("K1A 0B1 is not a postal code in Toronto")).toBeVisible();
    await expect(page.getByLabel("Street address")).toHaveValue("10 Queens Quay W");

    await page.getByLabel("Postal code", { exact: true }).fill("m5j 2n5");
    await page.getByLabel(/^Latitude/).fill("43.6408");
    await page.getByLabel(/^Longitude/).fill("-79.3775");
    await page.getByLabel(/^Phone/).fill("416-555-0142");
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) {
      await page.getByLabel(`${day} opens`).fill("08:00");
      await page.getByLabel(`${day} closes`).fill("22:00");
    }
    await page.locator('input[name="hours.sunday.closed"]').check();
    await page.getByRole("checkbox", { name: /I verified these hours/ }).check();
    // Previously visited pages stay mounted but hidden (instant back navigation), so controls
    // that also exist on the retailer page are located by role, which skips hidden elements.
    await page.getByRole("checkbox", { name: "Show on the website" }).check();
    await page.getByRole("button", { name: "Create store" }).click();
    await expect(page).toHaveURL(/\/admin\/stores\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByText("Store created.")).toBeVisible();
    const storeAdminUrl = page.url().replace(/\?created=1$/, "");

    // 4. Public store page, with verified hours and structured data for search engines
    await page.getByRole("link", { name: /View on the website/ }).click();
    await expect(page).toHaveURL(new RegExp(`${storePath}$`));
    await expect(page.getByRole("heading", { level: 1, name: storeName })).toBeVisible();
    await expect(page).toHaveTitle(`${storeName} – Grocery Store in Toronto, ON | DealsHub`);
    await expect(page.getByText("10 Queens Quay W, Toronto, ON M5J 2N5")).toBeVisible();
    await expect(page.getByRole("row", { name: /Monday/ })).toContainText(/8:00\s?a\.m\./);
    await expect(page.getByRole("row", { name: /Sunday/ })).toContainText("Closed");
    await expect(page.getByText(/Hours verified on/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "No verified deals for this store right now" })).toBeVisible();
    const jsonLd = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}");
    expect(jsonLd).toMatchObject({
      "@type": "GroceryStore",
      name: storeName,
      telephone: "+14165550142",
      address: { streetAddress: "10 Queens Quay W", addressLocality: "Toronto", postalCode: "M5J 2N5", addressCountry: "CA" },
    });
    expect(jsonLd.openingHoursSpecification).toHaveLength(6);

    // City store listing (grouped by retailer, with the permitted logo) and the city home page
    await page.goto("/ca/ontario/toronto/stores");
    const retailerSection = page.locator(`section#retailer-${retailerSlug}`);
    await expect(retailerSection.getByRole("heading", { name: retailerName })).toBeVisible();
    await expect(retailerSection.getByRole("link", { name: storeName })).toBeVisible();
    await expect(retailerSection.getByRole("img", { name: `${retailerName} logo` })).toBeVisible();
    await page.goto("/ca/ontario/toronto");
    await expect(page.getByRole("link", { name: new RegExp(`${retailerName}\\s*1 store`) })).toBeVisible();

    // 5. Archive (with confirmation): the store page becomes a real 404
    await page.goto(storeAdminUrl);
    await page.getByRole("button", { name: "Archive store" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
    await expect(page.getByText("Store archived. It is hidden from the website.")).toBeVisible();
    const response = await page.goto(storePath);
    expect(response?.status()).toBe(404);
  });

  test("a data reviewer can view retailers but not change them", async ({ page }) => {
    await page.goto("/login?next=/admin/retailers");
    await signIn(page, E2E_REVIEWER.email);
    await expect(page.getByRole("heading", { level: 1, name: "Retailers" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add retailer" })).toHaveCount(0);

    // Prepared retailers from the specification are listed, disabled, with no integration claimed.
    await page.getByLabel("Search by name").fill("No Frills");
    await page.getByRole("button", { name: "Apply" }).click();
    await page.getByRole("link", { name: "No Frills", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "No Frills" })).toBeVisible();
    await expect(page.getByText("Not started").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Disabled", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);

    await page.goto("/admin/retailers/new");
    await expect(page.getByText("Your role can view retailers but not add them.")).toBeVisible();
  });
});
