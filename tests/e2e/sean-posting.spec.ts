import { expect, test } from "@playwright/test";
import { bundledCatalogue } from "../../src/lib/service-catalogue/model";

test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

test("Post a job opens categories, advances once, keeps multiple services and floor text", async ({
  page,
}) => {
  await page.route("**/api/service-catalogue", (r) => r.fulfill({ json: bundledCatalogue }));
  let services: string[] = [];
  await page.route("**/api/questions?**", (r) => {
    services = new URL(r.request().url()).searchParams.getAll("subcategory_slug");
    return r.fulfill({
      json: {
        questions: ["Pickup floor", "Delivery floor", "Number of items"].map((label, i) => ({
          id: "q" + i,
          category_slug: "demenagement",
          label,
          field_type: "number",
          required: true,
        })),
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Post a job", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "What service are you looking for?" })).toBeVisible();
  const moving = page.getByRole("button", { name: "Moving", exact: true });
  await moving.click();
  await expect(page.getByRole("heading", { name: "Specify your need" })).toBeVisible();
  const help = page.getByRole("checkbox", { name: "Moving help", exact: true });
  const packing = page.getByRole("checkbox", { name: "Packing", exact: true });
  await help.click();
  await packing.click();
  await expect(help).toBeChecked();
  await expect(packing).toBeChecked();
  const back = page.getByRole("button", { name: "Back", exact: true });
  await back.click();
  await moving.click();
  await expect(help).toBeChecked();
  await expect(packing).toBeChecked();
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await next.click();
  const pickup = page.getByRole("textbox", { name: /Pickup floor/ });
  const delivery = page.getByRole("textbox", { name: /Delivery floor/ });
  await pickup.fill("Ground floor");
  await delivery.fill("2B");
  expect(services).toEqual(["aide-demenagement", "emballage"]);
  await expect(next).toBeDisabled();
  await page.getByRole("spinbutton").fill("3");
  await next.click();
  await expect(page.getByText("One time", { exact: true })).toBeVisible();
  await back.click();
  await expect(pickup).toHaveValue("Ground floor");
  await expect(delivery).toHaveValue("2B");
  await back.click();
  await back.click();
  await page.getByRole("button", { name: /Create custom job/i }).click();
  await expect(page.getByRole("heading", { name: "Tag your custom job" })).toBeVisible();
});

test.describe("desktop identity capture", () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, "Mobile uses its native file capture controls");
    await page.route("**/api/upload**", (r) => r.abort());
    await page.goto("/dashboard/account#kyc");
    await expect(page.getByRole("button", { name: "Capture front" })).toBeVisible();
  });
  test("ID front/back, retake, cancellation, video playback and signed uploads", async ({ page }) => {
    const requests: Array<Record<string, unknown>> = [];
    let cloud = 0;
    await page.route("**/api/upload**", async (r) => {
      const body = r.request().postDataJSON();
      requests.push(body);
      if (body.mode === "sign")
        return r.fulfill({
          json: {
            uploadUrl: new URL("/mock-cloud", page.url()).href,
            maxBytes: 104857600,
            fields: { apiKey: "mock", timestamp: 1, signature: "fake", folder: "mock" },
          },
        });
      return r.fulfill({
        json: {
          image: {
            id: body.upload.public_id,
            image_url: "/mock-preview",
            image_type: body.imageType,
            title: body.title,
          },
        },
      });
    });
    await page.route("**/mock-cloud", (r) => {
      cloud++;
      return r.fulfill({
        json: {
          public_id: "mock-" + cloud,
          signature: "fake",
          version: 1,
          resource_type: cloud === 3 ? "video" : "image",
        },
      });
    });
    await page.evaluate(() => {
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      const tracks: MediaStreamTrack[] = [];
      Object.assign(window, { tracks });
      navigator.mediaDevices.getUserMedia = async (options) => {
        if (options?.audio !== false) throw Error("Unexpected microphone request");
        const feed = await original(options);
        tracks.push(...feed.getTracks());
        return feed;
      };
    });
    const hasStopped = () =>
      page.evaluate(() =>
        (window as unknown as { tracks: MediaStreamTrack[] }).tracks.every((t) => t.readyState === "ended"),
      );
    const dialog = page.getByRole("dialog");
    const capture = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
    await page.getByRole("button", { name: "Capture front" }).click();
    await capture("Take photo");
    await capture("Retake");
    await capture("Take photo");
    await capture("Cancel");
    expect(requests).toHaveLength(0);
    expect(await hasStopped()).toBe(true);
    for (const [i, side] of ["front", "back"].entries()) {
      await page.getByRole("button", { name: "Capture " + side }).click();
      await capture("Take photo");
      await expect(dialog.getByAltText("Document preview")).toBeVisible();
      await capture("Use photo");
      await expect.poll(() => requests.length).toBe((i + 1) * 2);
      expect(requests.at(-1)).toMatchObject({
        mode: "complete",
        imageType: "id_document",
        title: "Government ID " + side,
      });
    }
    await page.getByRole("button", { name: "Record with camera" }).click();
    await capture("Start recording");
    await expect
      .poll(() => dialog.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(1);
    await capture("Stop recording");
    await expect(dialog.locator("video[controls]")).toBeVisible();
    expect(await hasStopped()).toBe(true);
    await capture("Use video");
    await expect.poll(() => requests.length).toBe(6);
    expect(requests.at(-1)).toMatchObject({ mode: "complete", imageType: "selfie_video" });
    expect(requests.map((b) => b.mode)).toEqual(["sign", "complete", "sign", "complete", "sign", "complete"]);
    await page.getByText("Continue on your phone", { exact: true }).click();
    await expect(page.getByAltText("Scan to open AnyJob verification on your phone")).toHaveAttribute(
      "src",
      "/verify-buyer.svg",
    );
  });
  test("permission denial leaves Browse available without upload", async ({ page }) => {
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException("Denied", "NotAllowedError");
      };
    });
    await page.getByRole("button", { name: "Capture back" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Camera access denied" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("button", { name: "Browse document" }).first()).toBeEnabled();
  });
});

test.describe("Post a job before hydration", () => {
  test.use({ javaScriptEnabled: false });
  test("the server-rendered button navigates even before the scripts load", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Post a job", exact: true }).first().click();
    await expect(page).toHaveURL(/\/questionnaire\??$/);
  });
});
