import { expect, test } from "@playwright/test";
import { POLICY_DOCUMENTS } from "../../src/lib/cms/policy-definitions";

test("admin publishes only the intended footer and policy edits", async ({ page }) => {
  test.setTimeout(120000);
  process.loadEnvFile(".env.local");
  const writes: Array<Array<{key: string; value: string}>> = [];
  await page.route("**/api/admin/settings", route => {
    writes.push(route.request().postDataJSON().settings);
    return route.fulfill({ json: { ok: true, message: "Saved changes." } });
  });
  await page.goto("/admin-login");
  await page.getByLabel("Admin email").fill(process.env.E2E_ADMIN_EMAIL!);
  await page.getByLabel("Password", {exact: true}).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", {name: "Enter admin console"}).click();
  await expect(page).toHaveURL(/\/admin$/, {timeout: 45000});
  await page.goto("/admin/settings?section=social");
  const instagram = page.getByLabel("Instagram", {exact:true});
  await instagram.fill("https://instagram.com.example.org/profile");
  await page.getByRole("button", {name: "Save social links"}).click();
  await expect(page.getByRole("status")).toContainText("valid HTTPS");
  expect(writes).toHaveLength(0);
  await instagram.fill("https://www.instagram.com/anyjob-test");
  await page.getByLabel("Facebook", {exact:true}).fill("");
  await page.getByRole("button", {name: "Save social links"}).click();
  await expect(page.getByRole("status")).toHaveText("Saved changes.");
  expect(writes[0].map(row => row.key)).toEqual(["footer_social_facebook","footer_social_instagram"]);
  await page.getByRole("tab", {name: /Policies/}).click();
  for (const doc of POLICY_DOCUMENTS) {
    await page.getByRole("button", {name: doc.title, exact:true}).click();
    await expect(page.getByRole("textbox", {name:"Page title", exact:true})).not.toHaveValue("");
    await page.getByRole("textbox", {name:"Page title", exact:true}).fill("QA " + doc.title);
    await page.getByRole("textbox", {name:"Section 1 heading", exact:true}).fill("QA heading");
    await page.getByRole("textbox", {name:"Section 1 content", exact:true}).fill("QA copy");
  }
  await page.getByRole("button", {name:"Save policies"}).click();
  await expect(page.getByRole("status")).toHaveText("Saved changes.");
  expect(writes[1]).toHaveLength(POLICY_DOCUMENTS.length * 3);
  expect(writes[1].every(row => row.key.startsWith("cms_policy_") && row.value.startsWith("QA"))).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test("footer renders configured profiles and hides blank links", async ({page}) => {
  await page.route("**/api/public/footer", route => route.fulfill({json:{
    social:[{label:"Instagram", href:"https://instagram.com/example"}],
    policies:[{label:"Privacy statement", href:"/privacy-policy"}],
  }}));
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link",{name:"Instagram"})).toHaveAttribute("href","https://instagram.com/example");
  await expect(footer.getByRole("link",{name:"Facebook"})).toHaveCount(0);
  await expect(footer.getByRole("link",{name:"Privacy statement"})).toHaveAttribute("href","/privacy-policy");
});
