import path from "node:path";
import { expect, type Page, test, type TestInfo } from "@playwright/test";
import { E2E_ADMIN, E2E_REVIEWER, E2E_STAFF_PASSWORD } from "./support/accounts";

/**
 * Phase 3 journeys: an admin builds the catalogue (subcategory, product with a permitted photo
 * and a barcode) which appears on the public site; probable duplicates are stopped when created,
 * raised for review when an edit creates one, and a data reviewer merges them, after which the
 * duplicate's URL redirects to the product kept.
 *
 * The E2E database keeps data between runs, so every name, brand and barcode is unique per run.
 * Next.js keeps previously visited pages mounted but hidden, and several pages here have forms
 * with the same labels, so fields are located by role (which skips hidden elements).
 */

async function signIn(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(E2E_STAFF_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

function runId(testInfo: TestInfo): string {
  return `${Date.now().toString(36)}${testInfo.project.name.startsWith("mobile") ? "m" : "d"}`;
}

/** A valid EAN-13 (check digit computed) that no other run uses. */
function uniqueEan13(): string {
  const body = `4${Date.now().toString().slice(-11)}`;
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

async function openDairyAndEggs(page: Page) {
  await page.goto("/admin/categories");
  await page.getByRole("link", { name: "Dairy & Eggs", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Dairy & Eggs" })).toBeVisible();
}

/** Opens the new-product form from the current category page and waits for it before typing. */
async function addProductHere(page: Page) {
  await page.getByRole("link", { name: "Add product" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Add product" })).toBeVisible();
}

test.describe("Admin: product catalogue", () => {
  test("an admin adds a subcategory and a product with a photo and barcode, shown on the public site", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const subcategoryName = `E2E Milk ${run}`;
    const brand = `E2E Dairy ${run}`;
    const barcode = uniqueEan13();
    const productPath = `/ca/ontario/toronto/products/e2e-dairy-${run}-2-percent-milk-2-l`;

    await page.goto("/login?next=/admin/categories");
    await signIn(page, E2E_ADMIN.email);
    await expect(page.getByRole("heading", { level: 1, name: "Categories" })).toBeVisible();
    // The suggested top-level categories from the specification are seeded.
    for (const name of ["Fruits & Vegetables", "Dairy & Eggs", "Pet Supplies"]) {
      await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    }

    // 1. Subcategory under Dairy & Eggs
    await openDairyAndEggs(page);
    await page.getByRole("link", { name: "Add subcategory" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Add category" })).toBeVisible();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(subcategoryName);
    await page.getByRole("combobox", { name: "Icon" }).selectOption("milk");
    await page.getByRole("button", { name: "Create category" }).click();
    await expect(page).toHaveURL(/\/admin\/categories\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByText("Category created.")).toBeVisible();
    await expect(page.getByText("Subcategory of Dairy & Eggs")).toBeVisible();

    // 2. Product: the API parses the size and checks the barcode
    await addProductHere(page);
    await expect(page).toHaveURL(/\/admin\/products\/new\?categoryId=[a-f0-9]{24}$/);
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("2% Milk");
    await page.getByRole("combobox", { name: /^Brand/ }).fill(brand);
    await page.getByRole("textbox", { name: "Package size" }).fill("2 litres");
    await page.getByRole("textbox", { name: /^Barcodes/ }).fill(`${barcode.slice(0, -1)}${(Number(barcode.at(-1)) + 1) % 10}`);
    await page.getByRole("textbox", { name: /^Attributes/ }).fill("fat: 2%");
    await page.getByRole("checkbox", { name: "Show on the website" }).check();
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page.getByText(/check digit\) does not match/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("2% Milk");

    await page.getByRole("textbox", { name: /^Barcodes/ }).fill(barcode);
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\/admin\/products\/[a-f0-9]{24}\?created=1$/);
    await expect(page.getByRole("heading", { level: 1, name: `${brand} 2% Milk` })).toBeVisible();
    await expect(page.getByText(`2 L · Dairy & Eggs › ${subcategoryName}`)).toBeVisible();

    // 3. Photo, with the reason DealsHub may display it
    await page.locator('input[type="file"]').filter({ visible: true }).setInputFiles(path.join(__dirname, "fixtures", "test-logo.png"));
    await page.getByRole("combobox", { name: "Why may DealsHub display this image?" }).selectOption("own_photo");
    await page.getByRole("checkbox", { name: "I confirm DealsHub has permission to display this image." }).check();
    await page.getByRole("button", { name: "Upload image" }).click();
    await expect(page.getByText("Image uploaded.", { exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: `${brand} 2% Milk` })).toBeVisible();

    // 4. Public product page: details, no invented prices, breadcrumb structured data
    await page.getByRole("link", { name: /View on the website/ }).click();
    await expect(page).toHaveURL(new RegExp(`${productPath}$`));
    await expect(page.getByRole("heading", { level: 1, name: "2% Milk" })).toBeVisible();
    await expect(page).toHaveTitle(`${brand} 2% Milk, 2 L – Toronto | DealsHub`);
    // (The admin page visited before stays mounted but hidden; scope to the visible page.)
    await expect(page.getByRole("main").getByText(barcode)).toBeVisible();
    await expect(page.getByRole("img", { name: `${brand} 2% Milk` })).toBeVisible();
    await expect(page.getByRole("heading", { name: "No verified prices right now" })).toBeVisible();
    const breadcrumbs = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}");
    expect(breadcrumbs["@type"]).toBe("BreadcrumbList");
    expect(breadcrumbs.itemListElement.map((item: { name: string }) => item.name)).toEqual(["Toronto", "Dairy & Eggs", subcategoryName, `${brand} 2% Milk`]);

    // Category page and city home
    await page.getByRole("link", { name: subcategoryName }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: subcategoryName })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`${brand}.*2% Milk.*2 L`) })).toBeVisible();
    await page.goto("/ca/ontario/toronto");
    await expect(page.getByRole("heading", { name: "Shop by category" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Dairy & Eggs\s*\d+ products?$/ })).toBeVisible();

    // Unknown products are real 404s
    const missing = await page.goto("/ca/ontario/toronto/products/no-such-product-anywhere");
    expect(missing?.status()).toBe(404);
  });

  test("a probable duplicate is stopped, an edit raises a review, and a reviewer merges the pair", async ({ page }, testInfo) => {
    const run = runId(testInfo);
    const brand = `E2E Yogurt ${run}`;

    await page.goto("/login");
    await signIn(page, E2E_ADMIN.email);
    await expect(page).toHaveURL(/\/admin$/);

    // Product A
    await openDairyAndEggs(page);
    await addProductHere(page);
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Greek Yogurt Plain");
    await page.getByRole("combobox", { name: /^Brand/ }).fill(brand);
    await page.getByRole("textbox", { name: "Package size" }).fill("650 g");
    await page.getByRole("checkbox", { name: "Show on the website" }).check();
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\/admin\/products\/[a-f0-9]{24}\?created=1$/);
    const keptPath = await page.getByRole("link", { name: /View on the website/ }).getAttribute("href");
    expect(keptPath).toBe(`/ca/ontario/toronto/products/e2e-yogurt-${run}-greek-yogurt-plain-650-g`);

    // The match checker reads a retailer-style listing: brand recognised, size read from the name.
    await page.goto(`/admin/matching/check?name=${encodeURIComponent(`${brand} Plain Greek Yoghurt 650g`)}`);
    await expect(page.getByRole("heading", { name: "Matched" })).toBeVisible();
    await expect(page.getByRole("definition").filter({ hasText: `${brand} (recognised in the name)` })).toBeVisible();

    // Product B looks like A: creating it is stopped until the admin decides
    await openDairyAndEggs(page);
    await addProductHere(page);
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Plain Greek Yoghurt");
    await page.getByRole("combobox", { name: /^Brand/ }).fill(brand);
    await page.getByRole("textbox", { name: "Package size" }).fill("650 g");
    await page.getByRole("checkbox", { name: "Show on the website" }).check();
    await page.getByRole("button", { name: "Create product" }).click();
    const duplicates = page.getByRole("region", { name: "Possible duplicates" });
    await expect(duplicates.getByRole("link", { name: `${brand} Greek Yogurt Plain` })).toBeVisible();
    await expect(duplicates.getByText("Same product", { exact: true })).toBeVisible();

    // It really is a different product: a vanilla yogurt.
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Vanilla Yogurt");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\/admin\/products\/[a-f0-9]{24}\?created=1$/);
    const duplicatePath = await page.getByRole("link", { name: /View on the website/ }).getAttribute("href");

    // A later edit turns it into a look-alike: saved, and a review is opened.
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Plain Greek Yoghurt");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Product saved. It now looks like another product, so a review was opened in Matching.")).toBeVisible();

    // A data reviewer merges the pair, keeping the original product.
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login\?signedOut=1$/);
    await page.goto("/login?next=/admin/matching");
    await signIn(page, E2E_REVIEWER.email);
    await expect(page.getByRole("heading", { level: 1, name: "Matching" })).toBeVisible();
    await page.getByRole("row", { name: new RegExp(`${brand} Plain Greek Yoghurt`) }).getByRole("link", { name: "Review" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Possible duplicate" })).toBeVisible();
    await expect(page.getByText(`Same brand (${brand})`)).toBeVisible();
    await page.getByRole("button", { name: `Same product: keep “${brand} Greek Yogurt Plain”` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Merge" }).click();
    // The decision is recorded with the reviewer's name, and the decision buttons are gone.
    await expect(page.getByText(new RegExp(`^By ${E2E_REVIEWER.name} on `))).toBeVisible();
    await expect(page.getByRole("button", { name: /^Same product: keep/ })).toHaveCount(0);

    // The duplicate's public URL now redirects to the product kept.
    await page.goto(duplicatePath!);
    await expect(page).toHaveURL(new RegExp(`${keptPath}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Greek Yogurt Plain" })).toBeVisible();
  });

  test("a data reviewer can view the catalogue but not change it", async ({ page }) => {
    await page.goto("/login?next=/admin/products");
    await signIn(page, E2E_REVIEWER.email);
    await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add product" })).toHaveCount(0);
    await page.goto("/admin/products/new");
    await expect(page.getByText("Your role can view products but not add them.")).toBeVisible();
    await page.goto("/admin/categories");
    await expect(page.getByRole("link", { name: "Add category" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Move / })).toHaveCount(0);
  });
});
