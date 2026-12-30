import { test, expect } from "@playwright/test";
import { DEFAULT_FEES, FEE_KEY } from "../../src/lib/booking-token";

test("Ireland admin validates and changes only fee settings", async ({ page }) => {
  test.setTimeout(120000);
  process.loadEnvFile(".env.local");
  const posts: Array<Array<{ key: string; value: string }>> = [];
  await page.route("**/api/admin/settings", (route) => {
    posts.push(route.request().postDataJSON().settings);
    return route.fulfill({ json: { ok: true, message: "Saved changes." } });
  });
  await page.goto("/admin-login");
  await page.getByLabel("Admin email").fill(process.env.E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Enter admin console" }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 45000 });
  const config = await page.request.get("/api/booking-fees?editor=1");
  expect(config.ok()).toBeTruthy();
  expect((await config.json()).canEdit).toBe(true);
  await page.goto("/admin/settings?section=pricing");
  await expect(page.getByText("Ireland booking fees", { exact: true })).toBeVisible();
  const save = page.getByRole("button", { name: "Save settings", exact: true });
  await page.getByLabel("Band 2 from", { exact: true }).fill("0");
  await save.click();
  await expect(page.getByText(/enter increasing thresholds/i)).toHaveCount(2);
  expect(posts).toHaveLength(0);
  await page.getByLabel("Band 2 from", { exact: true }).fill("32.50");
  await page.getByLabel("Band 4 fee", { exact: true }).fill("11.88");
  await page.getByLabel("Platform fee (%)").fill("16");
  await page.getByLabel("Annual pass (€)").fill("41.50");
  await expect(page.locator("output").first()).toContainText("€27.88");
  await page.getByRole("button", { name: "Add price band" }).click();
  await page.getByRole("button", { name: "Remove band 8", exact: true }).click();
  await save.click();
  await expect(page.getByText("Saved changes.", { exact: true })).toBeVisible();
  expect(posts[0].map((r) => r.key)).toEqual([FEE_KEY]);
  const rules = JSON.parse(posts[0][0].value);
  expect(rules).toMatchObject({ rateBps: 1600, annualCents: 4150 });
  expect(rules.bands[3].fee).toBe(1188);
  expect(rules.bands[1].from).toBe(3250);
});
test("pricing uses current fees and hides purchase for active pass", async ({ page }) => {
  let active = false;
  await page.route("**/api/booking-fees", (r) =>
    r.fulfill({
      json: { rules: { ...DEFAULT_FEES, annualCents: 4450 }, expiresAt: active ? "2099-01-01" : null },
    }),
  );
  await page.goto("/pricing");
  await expect(page.getByRole("button", { name: /Buy one year for €44.50/ })).toBeVisible();
  await page.getByText("Standard connection fees").click();
  await expect(page.getByText("€12.95", { exact: true })).toBeVisible();
  active = true;
  await page.reload();
  await expect(page.getByText(/Active until/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Buy one year/ })).toHaveCount(0);
});
