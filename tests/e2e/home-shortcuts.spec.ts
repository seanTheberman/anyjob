import { expect, test } from "@playwright/test";
import { bundledCatalogue } from "../../src/lib/service-catalogue/model";

test("a growing catalogue keeps nine home shortcuts and Others", async ({ page }, testInfo) => {
  const extra = { ...bundledCatalogue.categories[0], id: "extra", slug: "photography", name: "Photography" };
  await page.route("**/api/service-catalogue", route => route.fulfill({ json: {
    ...bundledCatalogue, categories: [extra, ...bundledCatalogue.categories],
  } }));
  await page.route("**/api/mobile/content", route => route.fulfill({ json: { content: {} } }));
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Photography", exact: true })).toBeVisible();
  await expect(footer.getByRole("link", { name: "Beauty", exact: true })).toBeVisible();
  const bar = page.getByRole("region", { name: "Quick actions" });
  const links = bar.getByRole("link");
  await expect(links).toHaveCount(10);
  expect(await links.evaluateAll(items => items.map(item => item.getAttribute("href")))).toEqual([
    "/questionnaire?work_type=shifts",
    ...["bricolage", "jardinage", "demenagement", "menage", "enfants", "animaux", "informatique", "aide-domicile"]
      .map(slug => `/questionnaire?category=${slug}`),
    "/questionnaire?category=custom&subcategory=custom-job",
  ]);
  const layout = await links.evaluateAll(items => items.map(item => ({
    top: item.getBoundingClientRect().top,
    icon: item.querySelector("svg")?.innerHTML,
    fits: item.scrollWidth <= item.clientWidth,
  })));
  expect(new Set(layout.map(item => item.icon)).size).toBe(10);
  expect(layout.every(item => item.fits)).toBe(true);
  expect(new Set(layout.map(item => item.top)).size).toBe(testInfo.project.use.isMobile ? 2 : 1);
  await bar.screenshot({ path: `output/quick-tabs/${testInfo.project.name}.png` });
  await bar.getByRole("link", { name: "Others" }).click();
  await expect(page).toHaveURL(/category=custom&subcategory=custom-job/);
});
