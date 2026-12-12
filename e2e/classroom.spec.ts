import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

test("teacher opens the batch's Google Classroom page", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.getByRole("link", { name: "Open batch" }).first().click();
  await page.waitForURL(/\/batch\/[0-9a-f-]{36}$/);
  await page.getByRole("navigation", { name: "Batch actions" }).getByRole("link", { name: "Google Classroom sync" }).click();
  const main = page.locator("main:visible").first();
  await expect(main.getByRole("heading", { name: "Google Classroom", level: 1 })).toBeVisible();
  // Either not set up yet, or ready to connect / already connected.
  await expect(main.getByRole("heading", { name: /Not set up yet|Connect|Connection/ }).first()).toBeVisible();
});

test("partner viewer has no Classroom sync link", async ({ page }) => {
  await signIn(page, "partner.viewer");
  await page.goto("/partner/students");
  const batchLink = page.locator("main:visible").getByRole("link", { name: /Panaah Data Analytics/ }).first();
  if (await batchLink.count()) {
    await batchLink.click();
    await expect(page.getByRole("link", { name: "Google Classroom sync" })).toHaveCount(0);
  }
});

test("daily sync refuses calls without the secret", async ({ request }) => {
  const r = await request.get("/api/classroom/cron");
  expect(r.status()).toBe(401);
});

test("a forged Google return is refused", async ({ page }) => {
  await signIn(page, "teacher.panaah");
  await page.goto("/api/classroom/callback?code=x&state=forged.state");
  await expect(page).not.toHaveURL(/\/classroom\?connected/);
});
